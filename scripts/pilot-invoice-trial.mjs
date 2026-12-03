import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdir,open,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {Pool} from 'pg';
import {investigateAttachment} from './pilot-attachment-trial.mjs';
import {observeRevisions} from './soak-statement-revisions.mjs';
import {exerciseCorrectionConsole} from './pilot-invoice-browser.mjs';
import {buildApp} from '../dist/src/app.js';
import {seedGateway} from '../dist/src/seed.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {provisionPilotRuntime,runtimeUsers} from '../dist/src/provision-pilot-runtime.js';
import {verifySupplierHandoff} from '../dist/src/verify-supplier-handoff.js';
import {captureIdentityCheckpoint,reconcileRestoredIdentities} from '../dist/src/operator-recovery-checkpoint.js';
import {receiptDigest} from '../dist/src/supplier-review-handoffs.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';

const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'},'playwright-module':{type:'string'},'browser-executable':{type:'string'},'endurance-seconds':{type:'string'},'interval-ms':{type:'string'},'cold-restore':{type:'boolean'}}});
assert.ok(values.output,'Supply --output NEW_DIRECTORY [--model LOCAL_NAME]');
const seconds=Number(values['endurance-seconds']??0),interval=Number(values['interval-ms']??30000);
assert.ok(Number.isInteger(seconds)&&seconds>=0&&seconds<=14400&&Number.isInteger(interval)&&interval>=200&&interval<=60000);
assert.ok(!seconds||!values['playwright-module'],'Run the endurance and browser variants on separate disposable databases.');
const out=resolve(values.output);await mkdir(out,{recursive:false});
const save=(name,data)=>writeFile(join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const events=await open(join(out,'events.jsonl'),'wx');
let db,runtime,app;
try{
  db=await operatorTestDatabase();const admin=db.pool;
  const secret=()=>randomBytes(32).toString('hex');
  const passwords={api:secret(),gateway:secret(),balance:secret()};
  await provisionPilotRuntime(admin,passwords);
  runtime=new Pool({host:admin.options.host,port:admin.options.port,database:admin.options.database,user:runtimeUsers.api,password:passwords.api});
  const identity=values.model?await investigationModelIdentity(values.model):null;
  process.env.WORK_ITEM_REQUIRE_NAMED_WRITES='true';
  if(values.model)process.env.SUPPLIER_CONTRACT_MODEL=values.model;
  // Explicit contract scope overrides this deployment default.
  process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE='standard';
  app=buildApp(runtime,false,undefined,secret(),false,secret());
  const origin=await app.listen({host:'127.0.0.1',port:0}),base='/finance/operations/supplier-billing';
  async function api(path,token,body,status=200){
    const start=performance.now(),method=body===undefined?'GET':'POST';
    const response=await fetch(origin+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(65000)});
    const data=await response.json();
    await events.writeFile(JSON.stringify({utc:new Date().toISOString(),method,path,status:response.status,code:data.code??null,
      durationMs:Math.round(performance.now()-start),digest:evidenceDigest(data)})+'\n');
    assert.ok([status].flat().includes(response.status),method+' '+path+' '+response.status+' '+JSON.stringify(data).slice(0,300));
    return {data,status:response.status};
  }
  const org=async name=>{
    await manageWorkItemOperator(admin,['create-org',name]);
    return await manageWorkItemOperator(admin,['create',name+'-finance','finance','read,open,accept,follow-up,escalate,collect-evidence',name]);
  };
  const north=await org('north-pilot'),south=await org('south-pilot');
  const ops=await manageWorkItemOperator(admin,['create','north-operations','operations','read,open,follow-up,collect-evidence','north-pilot']);
  const payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40),grant={origin:'https://example.invalid',payer,recipient};
  const seed=await seedGateway(admin,{...grant,organizationId:'north-pilot'});await seedGateway(admin,{...grant,organizationId:'south-pilot'});
  const vendor=base+'/merchants/'+seed.merchantId,when='2025-04-03T10:00:00.000Z';
  const subjectIds=Array.from({length:99},()=>randomUUID()),[request,priceRequest,planRequest,attachmentRequest]=subjectIds;
  await admin.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    SELECT id,'https://example.invalid/trace','0x'||encode(sha256(convert_to(id::text,'utf8')),'hex'),$2,$3,1000,$4,$5,'2025-04-03','spent',$6
    FROM unnest($1::uuid[]) id`,[subjectIds,payer,recipient,seed.merchantId,seed.taskId,when]);
  await admin.query(`INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at)
    SELECT id,id::text,'0x'||repeat('c',64),1000,$2 FROM unnest($1::uuid[]) id`,[subjectIds,when]);
  const clauses=[{id:'p1',text:'Connector: A repeated booking is separately billable only if the provider discarded the original operation key.'},
    {id:'p2',text:'Calls: Use the final price and currency on the completed carrier resource.'},
    {id:'p3',text:'Storage: Fees depend on the account plan and configuration effective at purchase.'},
    {id:'p4',text:'Transcription: Annex R determines the transcript charge. A signed receipt is used for operational tracking.',requiredAttachment:'Annex R'}];
  const terms={version:'april',unitPrice:'1000',basis:'execution',effectiveFrom:'2025-04-01T00:00:00Z',clause:'Use the following service-specific fee conditions.',
    qualifications:clauses,investigationProfile:'extended'};
  terms.source={reference:'contracts/2025-04',text:[terms.clause,...clauses.map(c=>c.text)].join('\n')};
  await api(vendor+'/terms',north,terms,201);
  await api(vendor+'/terms',north,terms,200);
  await api(vendor+'/terms',north,{...terms,investigationProfile:'core'},409);
  const notes=['Connector — disputes the repeat booking after a network timeout.','Calls — what did the carrier charge?',
    'Storage — was the account in the negotiated service class?', 'Transcription — the buyer has a receipt and questions the price of a transcript.'];
  const lines=subjectIds.map((id,i)=>({lineId:'L'+(i+1),requestId:id,units:1,amount:'1000',note:notes[i]??'Connector — monthly usage.'}));
  const original={reference:'APR-TEST',version:'april',start:'2025-04-01T00:00:00Z',end:'2025-05-01T00:00:00Z',
    lines:[...lines,{...lines[0],lineId:'L100'}]};
  const imported=(await api(vendor+'/statements',ops,original,201)).data;
  const path=base+'/statements/'+imported.id;
  const route=(review,subject)=>path+'/reviews/'+review+'/items/'+subject;
  const inspect=async(review,subject,attempt,planner='rules')=>(await api(route(review,subject)+'/investigations',north,{attempt,planner},[200,201])).data.run;
  const refresh=async()=>(await api(path+'/reviews',ops,{},200)).data.id;
  const inquiry=await inspect(imported.review.id,request,'first');
  assert.equal(inquiry.result.recommendation.question,'dedup-retention');assert.equal(inquiry.result.recommendation.outcome,'request-evidence');
  if(identity){
    const actual=await inspect(imported.review.id,request,'model-available','model');
    assert.equal(actual.status,'completed');assert.equal(actual.result.modelInvoked,true);assert.equal(actual.result.amountDecision,'withheld');
    await save('live-model.json',{model:identity,run:actual});
    const enabled=process.env.SUPPLIER_CONTRACT_MODEL;process.env.SUPPLIER_CONTRACT_MODEL='uninstalled-pilot-fixture:missing';
    try{
      const failed=await inspect(imported.review.id,request,'model-missing','model');
      assert.equal(failed.status,'failed');assert.equal(failed.result.stop,'unavailable');
      assert.equal(failed.result.recommendation,null);await save('unavailable-model.json',failed);
    }finally{process.env.SUPPLIER_CONTRACT_MODEL=enabled;}
  }
  const attachmentResult=await investigateAttachment({api,base,vendor,north,south,ops,request:attachmentRequest,statement:imported.id,revision:imported.review.id,
    save,model:identity,browser:values['playwright-module']?{origin,token:north,out,playwrightModule:values['playwright-module'],executable:values['browser-executable']}:null});
  const currentBeforeEscalation=await refresh();
  const escalated=(await api(route(currentBeforeEscalation,request)+'/decisions',north,{action:'escalate',reason:'One logical operation appears twice.'},201)).data.caseId;
  const postReply=(id,kind,token,record,status)=>api(path+'/items/'+id+'/party-replies/'+kind,token,record,status);
  const reply=(party,revision,document)=>({party,revision,coverage:'complete',sourceRef:party+'/owned-source-'+revision,observedAt:'2025-04-04T00:00:00Z',document});
  const key={requestId:request,operationKeyRef:'example-correlation',originalAttempt:'attempt-1',repeatAttempt:'attempt-2',originalAt:when,
    repeatAt:'2025-04-03T10:03:10Z',stateAtRetry:'retained'};
  await postReply(request,'dedup-retention',south,reply('buyer',1,key),404);
  await postReply(request,'dedup-retention',ops,reply('buyer',1,{...key,requestId:priceRequest}),422);
  await postReply(request,'dedup-retention',ops,reply('buyer',1,key),201);
  await postReply(request,'dedup-retention',ops,reply('buyer',1,key),200);
  await postReply(request,'dedup-retention',ops,reply('merchant',1,{...key,stateAtRetry:'evicted'}),201);
  const conflict=await inspect(await refresh(),request,'conflict');assert.equal(conflict.result.recommendation.outcome,'review-conflicting-sources');
  await save('conflicting-sources.json',conflict.result);
  await postReply(request,'dedup-retention',ops,reply('merchant',2,key),201);
  const price={requestId:priceRequest,resourceRef:'carrier-19',currency:'USD',state:'estimated',price:null,postedAt:null};
  await postReply(priceRequest,'provider-price',ops,{...reply('buyer',1,price),observedAt:'2025-04-02T00:00:00Z'},422);
  for(const party of ['buyer','merchant'])await postReply(priceRequest,'provider-price',ops,reply(party,1,price),201);
  const provisional=await inspect(await refresh(),priceRequest,'provisional');
  assert.equal(provisional.result.recommendation.outcome,'request-final-source');
  for(const party of ['buyer','merchant'])await postReply(priceRequest,'provider-price',ops,reply(party,2,{...price,state:'final',price:party==='buyer'?'0.000':'0',postedAt:when}),201);
  const plan={requestId:planRequest,accountPlan:'enterprise-eu',configurationRef:'archive/v3',effectiveFrom:'2025-04-01T00:00:00Z',effectiveUntil:null};
  await postReply(planRequest,'plan-configuration',ops,reply('buyer',1,{...plan,effectiveUntil:when}),422);
  for(const party of ['buyer','merchant'])await postReply(planRequest,'plan-configuration',ops,reply(party,1,plan),201);
  const finalReview=await refresh();
  for(const [id,kind] of [[request,'dedup-retention'],[priceRequest,'provider-price'],[planRequest,'plan-configuration']]){
    const run=await inspect(finalReview,id,'corroborated');assert.equal(run.result.recommendation.question,kind);
    assert.equal(run.result.recommendation.outcome,'review-supported-records');
    assert.equal(run.result.amountDecision,'withheld');await save(kind+'.json',run.result);
  }
  const originalRun=await inspect(finalReview,request,'corroborated');
  const handoff=(await api(route(finalReview,request)+'/handoffs',north,{attempt:'before-correction',advisoryId:originalRun.id},201)).data;
  const readOriginal=async()=>(await api(base+'/handoffs/'+handoff.receipt.id,north)).data;
  const firstPacket=await readOriginal();await save('original-handoff.json',firstPacket);
  const correction={...original,lines,supersedesId:imported.id,correctionReason:'The supplier withdrew the second charge for the retained operation key.'};
  await api(vendor+'/statements',ops,correction,403);await api(vendor+'/statements',south,correction,404);
  const pair=await Promise.all([api(vendor+'/statements',north,correction,[200,201]),api(vendor+'/statements',north,correction,[200,201])]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,201]);assert.equal(pair[0].data.id,pair[1].data.id);
  const corrected=pair[0].data;assert.equal(corrected.revision,2);assert.equal(corrected.review.report.totals.supplierLines,99);
  const stale=await api(route(finalReview,request)+'/decisions',north,{action:'accept',reason:'Attempt to accept retired charge.'},409);
  assert.equal(stale.data.code,'STATEMENT_SUPERSEDED');
  const retrograde=await api(base+'/statements/'+corrected.id+'/items/'+request+'/party-replies/dedup-retention',ops,
    {...reply('buyer',1,key),observedAt:'2025-04-03T15:00:00Z'},409);
  assert.equal(retrograde.data.code,'PARTY_REPLY_PRECEDES_INHERITED_SOURCE');
  const retired=(await api(path,north)).data;assert.equal(retired.replacedById,corrected.id);
  await api(path+'/reviews',ops,{},409);await api(path,south,undefined,404);
  const oldCase=(await api(base+'/cases/'+escalated,north)).data;assert.equal(oldCase.status,'resolved');assert.equal(oldCase.events[0].action,'statement-corrected');
  assert.ok(oldCase.replacementCaseId);
  const continued=(await api(base+'/cases/'+oldCase.replacementCaseId,north)).data;
  assert.equal(continued.previousCaseId,escalated);assert.equal(continued.status,'open');assert.equal(continued.events[0].action,'carried-forward');
  await api(base+'/cases/'+oldCase.replacementCaseId,south,undefined,404);
  const incompatible=await api(vendor+'/statements',north,{...correction,lines:lines.slice(1)},409);assert.equal(incompatible.data.code,'STATEMENT_CONTENT_CONFLICT');
  const list=(await api(base+'/statements',north)).data;assert.deepEqual(list.items.map(s=>s.id),[corrected.id]);
  const originalReceipt=await verifySupplierHandoff(await readOriginal(),handoff.receiptSha256);
  assert.equal(originalReceipt.verified,true);assert.deepEqual(firstPacket,await readOriginal());
  const spend=(await api(base+'/spending?from=2025-04-01&until=2025-05-01',north)).data;
  assert.deepEqual(spend.bills.map(b=>[b.id,b.billed]),[[corrected.id,'99000']]);assert.equal(spend.totals.posted,'99000');
  const correctedLine=base+'/statements/'+corrected.id+'/reviews/'+corrected.review.id+'/items/'+request;
  const inherited=(await api(correctedLine+'/investigations',north,{planner:'rules',attempt:'after-correction'},201)).data.run;
  assert.equal(inherited.result.recommendation.outcome,'review-supported-records');
  const issued=(await api(correctedLine+'/handoffs',north,{attempt:'after-correction',advisoryId:inherited.id},201)).data;
  const currentPacket=(await api(base+'/handoffs/'+issued.receipt.id,north)).data;
  assert.equal(currentPacket.content.statement.history.supersedesId,imported.id);
  assert.ok(currentPacket.content.item.purchase.partyReplies.every(r=>r.sourceStatementId===imported.id));
  const currentProof=await verifySupplierHandoff(currentPacket,issued.receiptSha256);assert.equal(currentProof.verifiedSourceRecords,2);
  await save('corrected-handoff.json',currentPacket);
  const counts=(await admin.query(`SELECT (SELECT count(*) FROM gateway_payment_journal)::int AS payments,
    (SELECT count(*) FROM gateway_payment_refunds)::int AS refunds,(SELECT count(*) FROM supplier_statements)::int AS revisions`)).rows[0];
  assert.deepEqual(counts,{payments:99,refunds:0,revisions:2});
  const endurance=seconds?await observeRevisions({seconds,interval,dir:out,api,base,vendor,north,south,initial:corrected,original,lines,request,receipt:handoff,initialCase:continued.id}):null;
  let browserResult=null;
  if(values['playwright-module']){
    const lastBill={...original,lines:lines.slice(0,98)};
    const reason='The supplier credited the final request after inspecting the usage record.';
    const thirdId=await exerciseCorrectionConsole({origin,token:north,otherToken:south,lastBill,reason,out,
      playwrightModule:values['playwright-module'],executable:values['browser-executable']});
    const thirdPath=base+'/statements/'+thirdId;
    const third=(await api(thirdPath,north)).data;
    assert.equal(third.statement.revision,3);assert.equal(third.statement.supersedesId,corrected.id);
    const lastLine=thirdPath+'/reviews/'+third.review.id+'/items/'+request;
    const advice=(await api(lastLine+'/investigations',north,{attempt:'second-correction',planner:'rules'},201)).data.run;
    const sealed=(await api(lastLine+'/handoffs',north,{attempt:'second-correction',advisoryId:advice.id},201)).data;
    const packet=(await api(base+'/handoffs/'+sealed.receipt.id,north)).data;
    assert.deepEqual(packet.content.statement.history.ancestors.map(a=>a.id),[imported.id,corrected.id]);
    assert.equal((await verifySupplierHandoff(packet,sealed.receiptSha256)).verifiedSourceRecords,2);
    const finalSpend=(await api(base+'/spending?from=2025-04-01&until=2025-05-01',north)).data;
    assert.deepEqual(finalSpend.bills.map(b=>[b.id,b.billed]),[[thirdId,'98000']]);assert.equal(finalSpend.totals.posted,'99000');
    assert.deepEqual(await readOriginal(),firstPacket);
    assert.equal((await api(vendor+'/statements',north,original)).data.id,imported.id);
    const former=(await api(base+'/cases/'+oldCase.replacementCaseId,north)).data;
    const successor=(await api(base+'/cases/'+former.replacementCaseId,north)).data;
    assert.equal(successor.previousCaseId,former.id);assert.equal(successor.status,'open');
    await save('third-handoff.json',packet);
    browserResult={status:'passed',actor:'scripted finance operator in Chromium',effectiveLines:98,billed:'98000',
      posted:'99000',ancestry:[imported.id,corrected.id,thirdId],originalReceiptPreserved:true,disputeCarriedForward:true};
    await save('browser-result.json',browserResult);
  }
  let restoreResult=null;
  if(values['cold-restore']){
    const revoked=await manageWorkItemOperator(admin,['create','removed-reviewer','operations','read','north-pilot']);
    await manageWorkItemOperator(admin,['revoke','removed-reviewer']);
    const authority=await captureIdentityCheckpoint(admin),pin=evidenceDigest(authority);
    const originals=(await admin.query('SELECT id::text FROM supplier_review_handoffs ORDER BY id')).rows;
    const packets=[];
    for(const r of originals){
      const value=(await api(base+'/handoffs/'+r.id,north)).data;
      packets.push({id:r.id,packetSha256:evidenceDigest(value),receiptSha256:receiptDigest(value.receipt)});
    }
    const finalBills=(await api(base+'/spending?from=2025-04-01&until=2025-05-01',north)).data.bills;
    await app.close();app=undefined;await runtime.end();runtime=undefined;
    restoreResult=await db.coldRestore(async restored=>{
      const service=new Pool({host:restored.options.host,port:restored.options.port,database:restored.options.database,user:runtimeUsers.api,password:passwords.api});
      const recovered=buildApp(service,false,undefined,secret(),false,secret(),undefined,pin);
      try{
        await recovered.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});
        await api('/health/ready',north,undefined,503);
        await api(base+'/handoffs/'+originals[0].id,north,undefined,503);
        await reconcileRestoredIdentities(restored,authority,pin,authority.capturedAt,true);
        await api('/health/ready',north);
        await api('/finance/session',revoked,undefined,401);
        await api(base+'/handoffs/'+originals[0].id,south,undefined,404);
        for(const entry of packets){
          const copy=(await api(base+'/handoffs/'+entry.id,north)).data;
          assert.equal(evidenceDigest(copy),entry.packetSha256);
          assert.equal((await verifySupplierHandoff(copy,entry.receiptSha256)).verified,true);
        }
        const fresh=(await api(base+'/spending?from=2025-04-01&until=2025-05-01',north)).data;
        assert.deepEqual(fresh.bills,finalBills);assert.equal(fresh.totals.posted,'99000');
        return {method:'cold physical copy of disposable PostgreSQL',pin,receipts:packets,preservedEffectiveBills:finalBills.map(b=>b.id),
          posted:fresh.totals.posted,revokedIdentityRejected:true,otherOrganizationRejected:true,admittedOnlyAfterCheckpoint:true};
      }finally{await recovered.close();await service.end();}
    });
    await save('restore-result.json',restoreResult);
  }
  await save('result.json',{status:'passed',restoredReceipts:restoreResult?.receipts.length??0,browser:browserResult,endurance,attachment:attachmentResult,source:'synthetic buyer and vendor records',humanParticipants:0,realFunds:false,model:identity,
    originalLines:100,originalBilled:imported.review.report.totals.billed,effectiveLines:99,effectiveBilled:spend.bills[0].billed,
    amountUnit:'atomic USDC',caseEvent:oldCase.events[0].action,originalReceipt,countsAtSecondRevision:counts});
  console.log('Passed the isolated 100-to-99 invoice correction and three evidence follow-ups.');
}finally{await events.close();await app?.close();await runtime?.end();await db?.close();}
