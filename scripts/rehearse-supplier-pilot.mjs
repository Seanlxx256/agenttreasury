// Exercise the offline forms with Chrome. Every recorded participant is explicitly a simulation.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {rehearseFeeReviewer} from './rehearse-fee-reviewer.mjs';
import {analyzeSupplierPilot,freezeSupplierReview} from './supplier-operator-pilot.mjs';

const {values}=parseArgs({options:{forms:{type:'string'},output:{type:'string'},'playwright-module':{type:'string'},'browser-executable':{type:'string'}}});
if(!values.forms||!values.output||!values['playwright-module'])throw Error('Supply --forms DIRECTORY --output NEW --playwright-module PATH [--browser-executable PATH]');
const read=async p=>JSON.parse(await readFile(p,'utf8')),out=resolve(values.output),forms=resolve(values.forms);
await mkdir(out,{recursive:false});
const {chromium}=await import(pathToFileURL(resolve(values['playwright-module'])).href);
const browser=await chromium.launch({headless:true,executablePath:values['browser-executable'],args:['--disable-background-networking','--disable-component-update','--disable-sync']});
const coordinator=await read(join(forms,'coordinator.json')),sessions=[],requests=[],errors=[];
try{
  for(const [k,cohort] of ['A','B','C'].entries()){
    const context=await browser.newContext({viewport:{width:1100,height:900},acceptDownloads:true});
    try{
      await context.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.protocol==='file:'||url.protocol==='blob:')return route.continue();
        requests.push(url.protocol);return route.abort();
      });
      const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
      await page.goto(pathToFileURL(join(forms,'cohort-'+cohort+'.html')).href);
      const visible=await page.locator('#packet').textContent(),packet=JSON.parse(visible);
      for(const text of ['"expected"','"grade"','"arm"','"method"','"assignments"','"correct"','"expectedClause"','"operative"'])assert.ok(!visible.includes(text));
      assert.deepEqual(packet.cases.map(c=>Object.keys(c.suggestion??{})).flat().filter(k=>!['outcome','citations'].includes(k)),[]);
      await page.locator('#alias').fill('automation-'+cohort);
      await page.locator('#participation').selectOption('automated-simulation');await page.locator('#consent').check();await page.locator('#start').click();
      for(let i=0;i<(k===2?6:12);i++){
        await page.getByRole('heading',{name:new RegExp('Case '+(i+1)+' of 12')}).waitFor();
        await page.getByRole('button',{name:'Inspect p1',exact:true}).click();
        const memo=page.getByLabel('Cite this record',{exact:false}).first();await memo.check();
        if(i===1){
          await page.getByRole('button',{name:'Inspect p2',exact:true}).click();
          await page.getByLabel('Cite this record',{exact:false}).last().check();await memo.uncheck();
        }
        const select=page.getByLabel('Your disposition');
        await select.selectOption('execution-meter');await select.selectOption('usage-quantity');
        if(i===2)await page.getByLabel('Escalate for additional human review').check();
        if(i===0)await page.screenshot({path:join(out,'cohort-'+cohort+'.png')});
        await page.getByRole('button',{name:i===3?'Skip this incident':'Record and continue'}).click();
      }
      const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Export current session'}).click();
      const filename=join(out,'automation-'+cohort+'.json');await (await downloading).saveAs(filename);
      const s=await read(filename);assert.equal(s.provenance,'automated-simulation');assert.equal(s.completed,k<2);sessions.push(s);
    }finally{await context.close();}
  }
  const blank=await read(join(forms,'blank-independent-review.json'));
  assert.throws(()=>freezeSupplierReview(coordinator,blank),/completed review/);
  const report=analyzeSupplierPilot(coordinator,sessions,null,null);
  assert.equal(report.groups[0].participants,0);assert.equal(report.groups[1].participants,3);assert.equal(report.groups[1].completed,2);
  assert.equal(report.rows.length,30);assert.equal(report.reference,null);assert.ok(report.rows.every(r=>r.correct===null));
  assert.throws(()=>analyzeSupplierPilot(coordinator,[sessions[0],sessions[0]],null,null),/Repeated/);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  const reviewerForm=await rehearseFeeReviewer(browser,forms,out,coordinator);
  await writeFile(join(out,'report.json'),JSON.stringify({...report,reviewerForm,browserErrors:errors,externalRequests:requests,scope:'Automated mechanical selections only. No independent review or human performance.'},null,2)+'\n',{flag:'wx'});
  console.log('Three automated participants, two complete and one partial; 30 readable decisions, zero human participants.');
}finally{await browser.close();}
