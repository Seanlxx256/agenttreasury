import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {freezeSupplierReview} from './supplier-operator-pilot.mjs';

export async function rehearseFeeReviewer(browser,forms,output,coordinator){
  const filename=join(forms,'independent-review.html');
  try{await readFile(filename);}catch(error){if(error.code==='ENOENT')return null;throw error;}
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:1100,height:900}});
  const external=[],errors=[];
  try{
    await context.route('**/*',route=>{
      const protocol=new URL(route.request().url()).protocol;
      if(protocol==='file:'||protocol==='blob:')return route.continue();
      external.push(protocol);return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(filename).href);
    const blank=JSON.parse(await page.locator('#source').textContent());
    assert.equal(blank.sourceDigest,coordinator.sourceDigest);
    assert.ok(blank.cases.every(c=>c.accepted.length===0&&!c.reason));
    assert.deepEqual(Object.keys(blank.cases[0]).sort(),['accepted','clauses','dispute','id','reason']);
    await page.getByRole('button',{name:'Export completed review'}).click();
    assert.match(await page.locator('#notice').innerText(),/at least ten/);
    const pair=async(doc)=>{
      await page.locator('#paragraph').selectOption('p1');await page.locator('#document').selectOption(doc);
      await page.getByRole('button',{name:'Add pairing'}).click();
    };
    const download=async(button,name)=>{
      const result=page.waitForEvent('download');await page.getByRole('button',{name:button}).click();
      const path=join(output,name);await (await result).saveAs(path);
      return JSON.parse(await readFile(path,'utf8'));
    };
    await pair('retry-timeline');await pair('retry-timeline');assert.match(await page.locator('#notice').innerText(),/already listed/);
    await pair('credit-memo');await page.getByRole('button',{name:'Remove p1 retry-timeline'}).click();
    await page.locator('#reason').fill('Mechanical browser check, no reference label.');
    await page.locator('#alias').fill('automated-review');await page.locator('#provenance').selectOption('practice');await page.locator('#exposure').selectOption('yes');
    const draft=await download('Download draft','practice-fee-draft.json');
    assert.equal(draft.reviewStatus,'draft');assert.equal(draft.cases[0].accepted.length,1);
    await page.reload();
    await page.locator('#resume').setInputFiles(join(output,'practice-fee-draft.json'));
    await page.getByText('Draft restored.',{exact:true}).waitFor();
    assert.equal(await page.locator('#provenance').inputValue(),'practice');
    assert.equal(await page.locator('#case').inputValue(),blank.cases[1].id);
    const altered=structuredClone(draft);altered.cases[0].dispute='different underlying request';
    await page.locator('#resume').setInputFiles({name:'altered.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))});
    await page.getByText('This draft does not match the original review packet.',{exact:true}).waitFor();
    for(const c of blank.cases.slice(1)){
      await page.locator('#case').selectOption(c.id);await pair('credit-memo');await page.locator('#reason').fill('Practice-only selection for a mechanical browser exercise.');
    }
    await page.locator('#case').selectOption(blank.cases[0].id);await pair('delivery-acceptance');
    await page.screenshot({path:join(output,'reviewer-form.png'),fullPage:true});
    const rehearsal=await download('Export completed review','practice-fee-completed.json');
    assert.equal(rehearsal.reviewStatus,'complete');assert.equal(rehearsal.independentlyReviewed,false);
    assert.equal(rehearsal.sawPrototypeAnswers,true);assert.equal(rehearsal.cases[0].accepted.length,2);
    assert.throws(()=>freezeSupplierReview(coordinator,rehearsal),/independent/);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    const report={passed:true,cases:12,multiplePaths:true,originalInputVerified:true,blankCompletionBlocked:true,duplicatePairRejected:true,partialResumed:true,
      alteredInputRejected:true,practiceExportRejectedAtFreeze:true,externalRequests:external,browserErrors:errors,independentParticipants:0};
    await writeFile(join(output,'independent-form-check.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});return report;
  }finally{await context.close();}
}
