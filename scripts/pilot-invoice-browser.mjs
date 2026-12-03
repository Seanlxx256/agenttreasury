import assert from 'node:assert/strict';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

async function operate({origin,token,playwrightModule,executable},action) {
  const {chromium}=await import(pathToFileURL(resolve(playwrightModule)).href);
  const browser=await chromium.launch({headless:true,executablePath:executable,
    args:['--disable-background-networking','--disable-component-update','--disable-sync']});
  try {
    const context=await browser.newContext({viewport:{width:1240,height:900}});
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.name+': '+e.message));
    async function signIn(value) {
      await page.locator('#token').fill(value);
      await page.locator('#login button').click();
      await page.locator('#supplier-refresh').click();
    }
    await page.goto(origin+'/finance');
    await signIn(token);
    const result=await action(page,signIn);
    assert.deepEqual(errors,[]);
    return result;
  }finally{await browser.close();}
}
export function exerciseCorrectionConsole(options) {
  const {otherToken,lastBill,reason,out}=options;
  return operate(options,async(page,signIn)=>{
    await page.getByRole('button',{name:/APR-TEST · revision 2/}).click();
    await page.getByText('Record a supplier correction',{exact:true}).click();
    await page.getByLabel('Corrected statement JSON file').setInputFiles({
      name:'april-corrected.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(lastBill))
    });
    await page.getByLabel('Reason for the supplier correction').fill(reason);
    const [posted]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/statements')),
      page.getByRole('button',{name:'Record corrected statement',exact:true}).click()
    ]);
    assert.equal(posted.status(),201);const issued=await posted.json();
    await page.getByText('Revision 3. '+reason,{exact:true}).waitFor();
    await page.locator('#supplier-detail h3').scrollIntoViewIfNeeded();
    await page.screenshot({path:join(out,'finance-correction.png')});
    await page.getByRole('button',{name:'View previous statement'}).click();
    await page.getByRole('button',{name:'View replacement statement'}).waitFor();
    assert.equal(await page.getByText('Record a supplier correction',{exact:true}).count(),0);
    await page.getByRole('button',{name:'View replacement statement'}).click();
    await page.getByText('Revision 3. '+reason,{exact:true}).waitFor();
    await page.locator('#logout').click();
    await signIn(otherToken);
    await page.getByText('No statements in this organization.',{exact:true}).waitFor();
    assert.equal(await page.locator('#supplier-detail').getByText('APR-TEST',{exact:true}).count(),0);
    return issued.id;
  });
}

export function approveAttachmentInConsole(options,body) {
  return operate(options,async page=>{
    await page.locator('#supplier-statements button').first().click();
    await page.getByText(body.reference+' · Attachment pending',{exact:true}).click();
    await page.getByLabel('Original attachment text file').setInputFiles({
      name:'approved-annex.txt',mimeType:'text/plain',buffer:Buffer.from(body.text)
    });
    await page.getByLabel('Operative attachment quote').fill(body.quote);
    await page.getByRole('button',{name:'Approve contract attachment'}).click();
    await page.getByText(body.reference+' · Approved attachment',{exact:true}).click();
    await page.getByText('Document checksum verified in this browser.',{exact:true}).waitFor();
    assert.equal(await page.locator('#supplier-detail mark').innerText(),body.quote);
    await page.locator('#supplier-detail mark').screenshot({path:join(options.out,'verified-attachment-quote.png')});
  });
}

export function acknowledgeCorrectionInConsole(options,caseId,note) {
  return operate(options,async page=>{
    await page.locator('#supplier-cases-refresh').click();
    const root=page.locator('#supplier-cases');
    await root.getByRole('button',{name:new RegExp('^Case '+caseId+' ·')}).click();
    await root.getByText('The supplier removed this disputed request.',{exact:false}).waitFor();
    await root.getByRole('button',{name:/Open effective statement revision/}).click();
    await page.locator('#supplier-detail').getByText(/Revision 3\./).waitFor();
    await root.getByLabel('Case action').selectOption('acknowledge-correction');
    await root.getByLabel('Reason',{exact:true}).fill(note);
    await root.screenshot({path:join(options.out,'withdrawn-charge-review.png')});
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/cases/'+caseId+'/transitions')),
      root.getByRole('button',{name:'Record case action'}).click()
    ]);
    assert.equal(response.status(),200);
    return response.json();
  });
}
