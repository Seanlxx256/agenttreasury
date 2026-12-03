// Isolated operator trial over local HTTP and a disposable DB. All sources are synthetic.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {exerciseEnterpriseLoad} from './enterprise-load.mjs';
import {exerciseQuantityReview} from './enterprise-quantity-trial.mjs';
import {buildApp} from '../dist/src/app.js';
import {verifySupplierHandoff} from '../dist/src/verify-supplier-handoff.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {seedGateway} from '../dist/src/seed.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';

const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'},'playwright-module':{type:'string'},'browser-executable':{type:'string'},'load-seconds':{type:'string'}}});
if(!values.output)throw new Error('Supply --output NEW_DIRECTORY [--model LOCAL] [--playwright-module PATH --browser-executable PATH]');
const dir=resolve(values.output);await mkdir(dir,{recursive:false});
const log=await open(join(dir,'events.jsonl'),'wx');
const event=async(type,data={})=>{await log.writeFile(JSON.stringify({utc:new Date().toISOString(),type,...data})+'\n');await log.sync();};
const save=(path,value)=>writeFile(join(dir,path),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
if(values.model)process.env.GATEWAY_WORK_ITEM_MODEL=values.model;
let browser,phase='initialize',appClosed=false;
const start=performance.now(),checks={},timing={};
try {
  const origin=await app.listen({host:'127.0.0.1',port:0});
  const finance='/finance/operations',base=finance+'/supplier-billing';
  const payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  async function org(name){
    await manageWorkItemOperator(pool,['create-org',name]);
    const ops=await manageWorkItemOperator(pool,['create',name+'-ops','operations','read,open,collect-evidence,follow-up,escalate',name]);
    const fin=await manageWorkItemOperator(pool,['create',name+'-finance','finance','read,open,accept,collect-evidence,follow-up,escalate,assign',name]);
    return {ops,fin,...await seedGateway(pool,{origin:'https://supplier.invalid',payer,recipient,organizationId:name})};
  }
  const a=await org('north'),b=await org('south');
  const vendor=base+'/merchants/'+a.merchantId;assert.equal(a.merchantId,b.merchantId);
  const api=async(path,token,body,expected=200)=>{
    const t=performance.now(),r=await fetch(origin+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(80_000)}),data=await r.json();
    await event('http',{method:body?'POST':'GET',path,status:r.status,responseDigest:evidenceDigest(data),durationMs:Math.round(performance.now()-t)});
    assert.ok([expected].flat().includes(r.status),'Unexpected HTTP '+r.status+' for '+path+' '+(data.code??''));return data;
  };
  async function purchase(owner,when,received,paid=true){
    const id=randomUUID(),nonce='0x'+randomBytes(32).toString('hex');
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,task_id,budget_day,budget_status,merchant_id,
      authorized_at,delivery,commitment_satisfied) VALUES($1,$2,$3,$4,$5,1000,$6,$7,$8,$9,$10,$11,$12)`,
      [id,'https://supplier.invalid/trace/'+id,nonce,payer,recipient,owner.taskId,when.slice(0,10),paid?'spent':'reserved',owner.merchantId,when,received?'{}':null,received?true:null]);
    if(paid)await pool.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,1000,$4)',[id,randomUUID(),nonce,when]);
    return id;
  }
  phase='fixtures';
  const terms={version:'jan-delivery',basis:'successful-delivery',unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00Z',clause:'Charge each distinct successful delivery once.'};
  terms.source={reference:'archive/jan-usage',text:'Supply agreement — January\n'+terms.clause+'\nEnd of approved fee terms.'};
  await api(vendor+'/terms',a.fin,terms,201);
  const lines=[],order=[];
  for(let i=1;i<=98;i++){
    const id=await purchase(a,'2025-01-10T09:00:00Z',true);order.push(id);
    await api(vendor+'/service-evidence',a.ops,{requestId:id,revision:1,kind:'delivery-receipt',coverage:'complete',
      sourceRef:'receipt/archive-'+i,observedAt:'2025-01-20T00:00:00Z',entries:['receipt-'+i]},201);
    lines.push({lineId:'line-'+i,requestId:id,units:1,amount:i===2?'2000':'1000'});
  }
  const retry=order[0];
  lines.push({lineId:'line-retry',requestId:retry,units:1,amount:'1000',note:'Vendor billed a second attempt for the same request.'},
    {lineId:'line-unlinked',requestId:randomUUID(),units:1,amount:'1000'});
  await purchase(a,'2025-01-20T09:00:00Z',true);const privateSouth=await purchase(b,'2025-01-20T09:00:00Z',true);
  const invoice={reference:'January service usage',version:terms.version,start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',lines};
  invoice.reference='January-service-usage';await save('synthetic-statement.json',invoice);
  await event('fixtures-ready',{supplierLines:lines.length,linkedBuyerOrders:99,otherOrganizationOrders:1});
  phase='browser-or-api-import';
  let page,context;
  const browserErrors=[];
  if(values['playwright-module']){
    const {chromium}=await import(pathToFileURL(resolve(values['playwright-module'])).href);
    browser=await chromium.launch({headless:true,executablePath:values['browser-executable'],args:['--disable-background-networking','--disable-component-update','--disable-sync']});
    context=await browser.newContext({viewport:{width:1250,height:900}});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    page=await context.newPage();page.on('pageerror',e=>browserErrors.push(e.name+': '+e.message.slice(0,140)));
    await page.goto(origin+'/finance');
    await page.locator('#token').fill(a.fin);await page.locator('#login button').click();await page.locator('#supplier-refresh').click();
    await page.getByText('Import billing documents',{exact:true}).click();
    await page.getByLabel('Merchant ID',{exact:true}).fill(a.merchantId);
    await page.getByLabel('Document type').selectOption('statements');
    await page.getByLabel('Billing document JSON file').setInputFiles(join(dir,'synthetic-statement.json'));
    await page.getByRole('button',{name:'Import document',exact:true}).click();
    await page.locator('#supplier-statements button').first().waitFor();
    checks.browserFileImport=true;
  }else await api(vendor+'/statements',a.ops,invoice,201);
  const {id,review}=await api(vendor+'/statements',a.ops,invoice,200);
  const item=review.report.items.find(i=>i.requestId===retry);
  assert.equal(item.status,'overbilled');assert.equal(review.report.totals.supplierLines,100);
  assert.equal(review.report.totals.grossPosted,'99000');assert.equal(review.report.totals.billed,'101000');
  assert.ok(!JSON.stringify(review).includes(privateSouth));checks.uniqueOriginalImport=true;
  const detail=base+'/statements/'+id,line=detail+'/reviews/'+review.id+'/items/'+retry;
  phase='operator-handoff';
  const investigated=await api(line+'/investigations',a.ops,{planner:'model',attempt:'standard-fee'},201);
  assert.equal(investigated.run.result.recommendation.outcome,'review-charge');assert.equal(investigated.run.result.modelInvoked,false);
  await save('fee-investigation.json',investigated);
  const escalation=await api(line+'/decisions',a.ops,{action:'escalate',reason:'Vendor charged twice and the complete delivery roster has one result.'},201);
  const caseDetail=await api(base+'/cases/'+escalation.caseId,a.fin);
  assert.equal(caseDetail.events[0].operatorId,'north-ops');checks.caseHandoff=true;
  await api(base+'/cases/'+escalation.caseId,b.fin,undefined,404);
  if(page){
    await page.locator('#supplier-statements button').first().click();
    await page.getByRole('button',{name:'Open original billing agreement'}).click();
    await page.getByText('Document checksum verified in this browser.',{exact:true}).waitFor();
    assert.equal(await page.locator('#supplier-detail mark').innerText(),terms.clause);
    await page.locator('#supplier-detail mark').screenshot({path:join(dir,'verified-original-clause.png')});
    checks.browserVerifiedOriginalClause=true;
    await page.locator('#supplier-detail button').filter({hasText:retry}).click();
    await page.getByRole('button',{name:'View latest investigation'}).click();
    await page.getByText('Please reconcile the listed units',{exact:false}).first().waitFor();
    await page.locator('#supplier-detail').screenshot({path:join(dir,'supplier-review.png'),animations:'disabled'});
    await page.locator('#supplier-cases-refresh').click();await page.locator('#supplier-cases button').first().click();
    await page.getByText('Fee case '+escalation.caseId,{exact:true}).waitFor();
    await page.getByText('Owner, priority and deadline',{exact:true}).click();
    await page.getByLabel('Assigned operator ID (leave blank for queue)').fill('north-finance');
    await page.getByLabel('Review priority').selectOption('high');
    await page.getByLabel('Reason for assignment').fill('Finance owner for the January supplier discrepancy.');
    const assigned=page.waitForResponse(r=>r.url().includes('/cases/'+escalation.caseId)&&r.request().method()==='GET');
    await page.getByRole('button',{name:'Save case assignment'}).click();await assigned;
    await page.getByRole('button',{name:'View case queue'}).click();await page.getByLabel('Queue',{exact:true}).selectOption('mine');
    const own=page.locator('#triage-cases button').filter({hasText:'north-finance'});await own.first().waitFor();
    assert.ok((await own.first().innerText()).includes('high'));
    await page.locator('#triage-cases').screenshot({path:join(dir,'named-assignment.png')});
    checks.browserSourceAndInquiry=true;checks.browserOwnedQueue=true;
  }
  phase='organization-reports';
  const spend=await api(base+'/spending?from=2025-01-01&until=2025-02-01',a.fin);
  assert.equal(spend.totals.netPosted,'99000');assert.equal(spend.totals.unresolvedBillGroups,4);
  await save('organization-spending.json',spend);
  const preview=await api(vendor+'/policy-preview',a.fin,{from:'2025-01-01',until:'2025-02-01',dailyCap:'2000'});
  assert.equal(preview.blocked,96);await save('policy-preview.json',preview);
  const activities=[],seen=new Set();let cursor;
  do {
    const pageOfCash=await api(base+'/spending/activity?from=2025-01-01&until=2025-02-01'+(cursor?'&cursor='+cursor:''),a.fin);
    for(const posting of pageOfCash.items){assert.ok(!seen.has(posting.requestId));seen.add(posting.requestId);activities.push(posting);}
    cursor=pageOfCash.nextCursor;
    if(cursor&&activities.length===25){
      await api(base+'/spending/activity?from=2025-01-01&until=2025-02-01&cursor='+cursor,b.fin,undefined,400);
      await api(base+'/spending/activity?from=2025-01-02&until=2025-02-01&cursor='+cursor,a.fin,undefined,400);
    }
  }while(cursor);
  assert.equal(activities.length,99);assert.ok(!seen.has(privateSouth));assert.equal(activities.reduce((sum,e)=>sum+BigInt(e.amountUnits),0n),99000n);
  await save('spend-activity.json',activities);checks.paginatedCashTies=true;
  const allocationPath=finance+'/distribution-reviews',allocation=JSON.parse(await readFile(new URL('../docs/examples/simulated-usdc-distribution.json',import.meta.url),'utf8'));
  if(!page)await api(allocationPath,a.fin,allocation,201);
  if(page){
    await page.locator('#distribution-start').click();
    await page.getByLabel('Synthetic holder and transfer file').setInputFiles(fileURLToPath(new URL('../docs/examples/simulated-usdc-distribution.json',import.meta.url)));
    await page.getByRole('button',{name:'Import simulation',exact:true}).click();
    await page.locator('#distribution-controls button').filter({hasText:allocation.reference}).click();
    await page.getByText('Contradictory transfer records',{exact:true}).waitFor();
    await page.locator('#distribution-detail').screenshot({path:join(dir,'distribution-review.png'),animations:'disabled'});
    await page.locator('#spend-window input[name=from]').fill('2025-01-01');await page.locator('#spend-window input[name=until]').fill('2025-02-01');
    await page.getByRole('button',{name:'View spending',exact:true}).click();await page.getByLabel('Proposed daily gross authorization cap (USDC)').fill('0.002');
    await page.getByRole('button',{name:'Preview daily cap'}).click();await page.getByText('Requests blocked',{exact:true}).waitFor();
    await page.locator('#company-spend-detail').screenshot({path:join(dir,'company-spending.png'),animations:'disabled'});
    await page.getByRole('button',{name:'View all cash postings',exact:true}).click();await page.getByText('Payment and refund postings',{exact:true}).waitFor();
    assert.ok((await page.locator('#company-spend-detail summary').count())>=25);
    await page.locator('#logout').click();await page.locator('#token').fill(b.fin);await page.locator('#login button').click();
    await page.locator('#supplier-refresh').click();await page.getByText('No statements in this organization.').waitFor();
    assert.ok(!(await page.locator('#supplier-detail').innerText()).includes(retry));checks.browserTenantSwitch=true;
  }
  const allocationResult=await api(allocationPath,a.fin,allocation,200),allocationView=await api(allocationPath+'/'+allocationResult.id,a.fin);
  assert.equal(allocationView.report.totals.expected,'1000000');assert.equal(allocationView.report.totals.disputedLogKeys,1);
  await api(allocationPath+'/'+allocationResult.id,b.fin,undefined,404);await save('distribution-review.json',allocationView);
  checks.simulatedDistribution=true;
  if(values['load-seconds']){
    phase='multi-tenant-load';
    const load=await exerciseEnterpriseLoad({origin,north:a.fin,south:b.fin,base,detail,vendor,invoice,pool,seconds:Number(values['load-seconds']),
      onTier:async r=>{await save('load-'+r.concurrency+'.json',r);await event('load-tier',{concurrency:r.concurrency,requests:r.requests,errors:r.unexpected});}});
    await save('load-summary.json',load);checks.heldUnderSyntheticLoad=true;
  }
  phase='real-model-if-configured';
  if(values.model){
    const conditional={...terms,version:'feb-conditional',effectiveFrom:'2025-02-01T00:00:00Z',
      qualifications:[{id:'waiver',text:'A second attempt is free when it was sent within ten minutes of the original gateway timeout.'}]};
    conditional.source={reference:'archive/feb-retry',text:'February fee schedule.\n'+conditional.clause+'\n'+conditional.qualifications[0].text};
    await api(vendor+'/terms',a.fin,conditional,201);
    const requestId=await purchase(a,'2025-02-10T09:00:00Z',false,false);
    const feb=await api(vendor+'/statements',a.ops,{reference:'feb-retries',version:conditional.version,start:'2025-02-01T00:00:00Z',end:'2025-03-01T00:00:00Z',
      lines:[{requestId,lineId:'retry',amount:'1000',units:1,note:'Second submission generated an invoice.'}]},201);
    const actual=await api(base+'/statements/'+feb.id+'/reviews/'+feb.review.id+'/items/'+requestId+'/investigations',a.ops,{planner:'model',attempt:'local-model'},201);
    assert.equal(actual.run.result.modelInvoked,true);assert.equal(actual.run.result.amountDecision,'withheld');
    await save('conditional-agent.json',actual);assert.equal(actual.run.result.stop,'finished');
    assert.equal(actual.run.result.recommendation.question,'retry-timeline');assert.equal(actual.run.result.recommendation.clauseId,'waiver');
    if(page){
      await page.locator('#logout').click();await page.locator('#token').fill(a.fin);await page.locator('#login button').click();
      await page.locator('#supplier-refresh').click();await page.locator('#supplier-statements button').filter({hasText:'feb-retries'}).click();
      await page.getByRole('button',{name:'Open original billing agreement'}).click();
      await page.getByText('Document checksum verified in this browser.',{exact:true}).waitFor();
      await page.getByLabel('Highlight a clause').selectOption('1');
      assert.equal(await page.locator('#supplier-detail mark').innerText(),conditional.qualifications[0].text);
      for(const [party,offset] of [['buyer','02'],['merchant','22']]){
        const response={party,revision:1,coverage:'complete',sourceRef:party+'/independent-archive',observedAt:'2025-02-11T00:00:00Z',
          document:{originalRef:'attempt-001',repeatRef:'attempt-002',originalAt:'2025-02-10T09:00:00Z',repeatAt:'2025-02-10T09:'+offset+':00Z',trigger:'timeout'}};
        await save(party+'-source.json',response);
        await page.getByText('Record a response to the inquiry',{exact:true}).click();
        await page.getByLabel('Party response JSON file').setInputFiles(join(dir,party+'-source.json'));
        const loaded=page.waitForResponse(r=>r.url().endsWith('/statements/'+feb.id)&&r.request().method()==='GET'&&r.status()===200);
        await page.getByRole('button',{name:'Record response and refresh evidence'}).click();await loaded;
        await page.getByText('Record a response to the inquiry',{exact:true}).waitFor();
      }
      const completed=page.waitForResponse(r=>r.url().endsWith('/investigations')&&r.request().method()==='POST',{timeout:80000});
      await page.getByRole('button',{name:'Investigate with Agent'}).click();
      const result=await (await completed).json();
      assert.equal(result.run.result.modelInvoked,true);assert.equal(result.run.result.recommendation.outcome,'review-conflicting-sources');
      assert.equal(result.run.result.amountDecision,'withheld');await page.locator('#supplier-detail p').filter({hasText:result.run.result.recommendation.draft}).waitFor();
      await save('conditional-agent-after-replies.json',result);
      await page.locator('#supplier-detail').screenshot({path:join(dir,'contradictory-original-replies.png')});
      const sourcePanel=page.getByText('Internal evidence handoff',{exact:true});await sourcePanel.click();
      const issuing=page.waitForResponse(r=>r.url().endsWith('/handoffs')&&r.request().method()==='POST');
      await page.getByRole('button',{name:'Prepare evidence handoff'}).click();const issued=await (await issuing).json();
      const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Download verified evidence file'}).click();
      const file=await downloading;await file.saveAs(join(dir,'internal-fee-handoff.json'));
      const packet=JSON.parse(await readFile(join(dir,'internal-fee-handoff.json'),'utf8'));
      const independent=await verifySupplierHandoff(packet,issued.receiptSha256);
      assert.equal(independent.externallyPinned,true);assert.equal(independent.verifiedSourceRecords,2);
      await save('independent-offline-verification.json',independent);await save('issuer-receipt.json',issued);
      await api(base+'/handoffs/'+issued.receipt.id,b.fin,undefined,404);
      checks.browserIndependentPartyConflict=true;checks.browserDownloadedVerifiedHandoff=true;
    }
    await pool.query("INSERT INTO gateway_payment_observations(request_id,source,evidence) VALUES($1,'worker',$2)",[requestId,JSON.stringify({status:'pending',id:randomUUID()})]);
    const q=finance+'/payment-work-items',evidence=await api(q+'/purchases/'+requestId+'/evidence',a.ops,{},201);
    const w=await api('/finance/gateway-purchases/'+requestId+'/investigation/'+evidence.runId+'/work-items',a.ops,{incident:'payment-timeout'},201);
    const before=await api(q+'/'+w.id,a.ops);
    const shadow=await api(q+'/'+w.id+'/shadows',a.ops,{attempt:'comparison-1'},201);await save('actual-model-shadow.json',shadow);
    const after=await api(q+'/'+w.id,a.ops);assert.deepEqual(before.trace,after.trace);assert.equal(before.version,after.version);
    checks.actualShadowCanonicalUnchanged=true;
  }
  phase='metered-usage-review';
  checks.quantityReview=await exerciseQuantityReview({api,purchase,save,dir,pool,page,base,vendor,north:a,south:b});
  assert.deepEqual(browserErrors,[]);checks.browserErrors=browserErrors;
  if(browser){await browser.close();browser=undefined;}
  await app.close();appClosed=true;
  phase='cold-restore';
  const snapshot=async db=>{
    const tables=['supplier_billing_terms','supplier_service_evidence','supplier_statements','supplier_statement_reviews','supplier_review_captures',
      'supplier_statement_decisions','supplier_fee_cases','supplier_fee_case_events','operator_advisory_runs','operator_advisory_attempt_events','operator_access_denials','simulated_distribution_reviews','gateway_investigation_work_items','gateway_payment_journal','gateway_refund_requests','supplier_party_replies','operator_credential_events','supplier_review_handoffs','supplier_quantity_readings'];
    const result={};
    for(const table of tables){
      const {rows}=await db.query('SELECT to_jsonb(t) AS row FROM '+table+' t ORDER BY to_jsonb(t)::text');
      result[table]={rows:rows.length,sha256:evidenceDigest(rows)};
    }
    return result;
  };
  const before=await snapshot(pool);const restoreAt=performance.now();const after=await db.coldRestore(snapshot);
  timing.coldRestoreMs=Math.round(performance.now()-restoreAt);assert.deepEqual(before,after);checks.coldRestore=true;
  await save('restore-comparison.json',{before,after});await event('restored',{tableCount:Object.keys(before).length,ms:timing.coldRestoreMs});
  await save('report.json',{status:'passed',data:'synthetic',humanParticipants:0,model:values.model??null,browser:!!page,checks,timing,
    totalMs:Math.round(performance.now()-start),financial:{posted:'99000',billed:'101000',unit:'atomic-USDC',realFundsUsed:false}});
  console.log('Enterprise acceptance passed.');
}catch(err){
  const message=String(err.message).replace(/wop_[a-zA-Z0-9_-]{40,}/g,'[test-token]').slice(0,1000);
  await event('failure',{phase,message});await save('failure.json',{phase,message});console.error(phase+': '+message);process.exitCode=1;
}finally{if(browser)await browser.close();if(!appClosed)await app.close();await db.close();await log.close();}
