import assert from 'node:assert/strict';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {mkdir, open, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {Pool} from 'pg';
import {buildApp} from '../dist/src/app.js';
import {migrate, schemaVersion} from '../dist/src/migrate.js';
import {provisionPilotRuntime, runtimeUsers} from '../dist/src/provision-pilot-runtime.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {seedGateway} from '../dist/src/seed.js';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {acknowledgeCorrectionInConsole} from './pilot-invoice-browser.mjs';

const {values}=parseArgs({options:{output:{type:'string'},'previous-runtime':{type:'string'},
  'playwright-module':{type:'string'},'browser-executable':{type:'string'}}});
assert.ok(values.output,'Supply --output NEW_DIRECTORY');
const dir=resolve(values.output);
await mkdir(dir,{recursive:false});
const events=await open(join(dir,'events.jsonl'),'wx');
const secret=()=>randomBytes(32).toString('hex');
const base='/finance/operations/supplier-billing';
let cluster,admin,runtime,app,origin;
try{
  cluster=await operatorTestDatabase();
  await cluster.pool.query('CREATE DATABASE withdrawn_drill TEMPLATE template0');
  const {host,port,user,password}=cluster.pool.options;
  admin=new Pool({host,port,user,password,database:'withdrawn_drill'});
  const credentials={api:secret(),gateway:secret(),balance:secret()};
  const old=values['previous-runtime'];
  const previous=name=>import(pathToFileURL(join(resolve(old),'dist','src',name+'.js')).href);
  if(old){
    const prior=await previous('migrate');
    assert.equal(prior.schemaVersion,75,'Use an archived schema-75 runtime');
    await prior.migrate(admin);
    await (await previous('provision-pilot-runtime')).provisionPilotRuntime(admin,credentials);
  }else{await migrate(admin);await provisionPilotRuntime(admin,credentials);}
  runtime=new Pool({host,port,user:runtimeUsers.api,password:credentials.api,database:'withdrawn_drill'});
  process.env.WORK_ITEM_REQUIRE_NAMED_WRITES='true';
  async function start(build){
    app=build(runtime,false,undefined,secret(),false,secret());
    origin=await app.listen({host:'127.0.0.1',port:0});
  }
  await start(old?(await previous('app')).buildApp:buildApp);
  async function call(path,token,body,status=200){
    const response=await fetch(origin+base+path,{method:body?'POST':'GET',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,
      signal:AbortSignal.timeout(7000)});
    const result=await response.json();
    await events.writeFile(JSON.stringify({at:new Date().toISOString(),method:body?'POST':'GET',path,status:response.status,
      error:result.code??null,responseSha256:createHash('sha256').update(JSON.stringify(result)).digest('hex')})+'\n');
    assert.ok([status].flat().includes(response.status),JSON.stringify(result).slice(0,350));
    return result;
  }
  async function staff(org){
    await manageWorkItemOperator(admin,['create-org',org]);
    return manageWorkItemOperator(admin,['create',org+'-finance','finance','read,open,collect-evidence,follow-up,accept,escalate',org]);
  }
  const north=await staff('withdrawal-north'),south=await staff('withdrawal-south');
  const ops=await manageWorkItemOperator(admin,['create','withdrawal-operator','operations','read,open,collect-evidence,follow-up','withdrawal-north']);
  const merchant=await seedGateway(admin,{origin:'https://supplier.invalid',payer:'0x'+'1'.repeat(40),recipient:'0x'+'2'.repeat(40),organizationId:'withdrawal-north'});
  const vendor='/merchants/'+merchant.merchantId;
  await call(vendor+'/terms',north,{basis:'execution',unitPrice:'1000',version:'jan',effectiveFrom:'2025-01-01T00:00:00Z',clause:'One charge per completed job.'},201);
  const lines=Array.from({length:4},(_,i)=>({lineId:'row-'+i,requestId:randomUUID(),units:1,amount:'1000'}));
  const original={reference:'JAN-WITHDRAWALS',version:'jan',start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',lines};
  const first=await call(vendor+'/statements',north,original,201);
  const dispute=(statement,line,action,reason)=>call('/statements/'+statement.id+'/reviews/'+statement.review.id+'/items/'+line.requestId+'/decisions',north,{action,reason},201);
  const ids=[];
  for(const line of lines.slice(0,3))ids.push((await dispute(first,line,'escalate','Buyer has no original request for this charge.')).caseId);
  const secondBody={...original,lines:lines.slice(2),supersedesId:first.id,correctionReason:'The supplier withdrew the first two lines.'};
  const second=await call(vendor+'/statements',north,secondBody,201);
  assert.equal((await call(vendor+'/statements',north,secondBody)).id,second.id);
  const caseAt=(id,token=north)=>call('/cases/'+id,token);
  const sourceHistories={};
  if(old){
    for(const id of ids.slice(0,2)){
      const prior=await caseAt(id);assert.equal(prior.status,'resolved');assert.equal(prior.replacementCaseId,null);
      sourceHistories[id]=prior.events.map(e=>[e.version,e.action,e.operatorId,e.reviewId]);
    }
    await app.close();app=undefined;
    await Promise.all([migrate(admin),migrate(admin)]);
    await provisionPilotRuntime(admin,credentials);
    await start(buildApp);
  }
  for(const id of ids.slice(0,2)){
    const row=await caseAt(id);assert.equal(row.awaitingCorrectionReview,true);assert.equal(row.status,'open');
    assert.equal(row.correction.statementId,second.id);assert.equal(row.correction.requestPresent,false);
    if(old){
      assert.equal(row.events[0].role,'migration');
      assert.deepEqual(row.events.slice(1).map(e=>[e.version,e.action,e.operatorId,e.reviewId]),sourceHistories[id]);
    }
  }
  const carried=await caseAt(ids[2]);
  assert.equal(carried.status,'resolved');assert.ok(carried.replacementCaseId);
  assert.equal((await caseAt(carried.replacementCaseId)).previousCaseId,ids[2]);
  const listed=await call('/cases',north);
  for(const id of ids.slice(0,2))assert.ok(listed.items.some(row=>row.id===id&&row.awaitingCorrectionReview));
  await call('/cases/'+ids[0],south,undefined,404);
  const third=await call(vendor+'/statements',north,{...original,lines:lines.slice(1),supersedesId:second.id,
    correctionReason:'One removed request appears again with the supplier explanation.'},201);
  const a=await caseAt(ids[0]),b=await caseAt(ids[1]);
  assert.equal(a.correction.statementId,third.id);assert.equal(a.correction.requestPresent,false);
  assert.equal(b.correction.statementId,third.id);assert.equal(b.correction.requestPresent,true);
  const transition=(id,token,data,status=200)=>call('/cases/'+id+'/transitions',token,data,status);
  const note='Compared the effective supplier statement and the original disputed charge.';
  const ack=row=>({action:'acknowledge-correction',expectedVersion:row.version,reviewId:row.correction.reviewId,note});
  assert.equal((await transition(a.id,north,{...ack(a),reviewId:second.review.id},409)).code,'REFRESH_BILLING_EVIDENCE');
  await transition(a.id,south,ack(a),404);
  await transition(a.id,ops,ack(a),403);
  assert.equal((await transition(b.id,north,ack(b),409)).code,'REAPPEARING_CHARGE_REQUIRES_ACCEPTED_REVIEW');
  if(values['playwright-module']){
    const result=await acknowledgeCorrectionInConsole({origin,token:north,out:dir,
      playwrightModule:values['playwright-module'],executable:values['browser-executable']},a.id,note);
    assert.equal(result.created,true);
  }else{assert.equal((await transition(a.id,north,ack(a))).created,true);}
  assert.equal((await transition(a.id,north,ack(a))).created,false);
  await dispute(third,lines[1],'accept','The finance operator separately reviewed the reinstated charge.');
  const pair=await Promise.all([transition(b.id,north,ack(b)),transition(b.id,north,ack(b))]);
  assert.deepEqual(pair.map(v=>v.created).sort(),[false,true]);
  const decisions=[];
  for(const id of ids.slice(0,2)){
    const row=await caseAt(id);
    assert.equal(row.status,'resolved');assert.equal(row.awaitingCorrectionReview,false);
    assert.equal(row.events[0].operatorId,'withdrawal-north-finance');assert.equal(row.events[0].reviewId,third.review.id);
    assert.equal(row.events.filter(e=>e.action==='acknowledge-correction').length,1);
    decisions.push({id,requestId:row.requestId,history:row.events});
  }
  const fourthBody={...original,supersedesId:third.id,correctionReason:'The supplier has billed the previously acknowledged withdrawal again.'};
  const fourthPair=await Promise.all([1,2].map(()=>call(vendor+'/statements',north,fourthBody,[200,201])));
  assert.equal(fourthPair[0].id,fourthPair[1].id);
  assert.deepEqual(fourthPair.map(v=>v.created).sort(),[false,true]);
  const historical=await caseAt(a.id);
  assert.equal(historical.status,'resolved');assert.equal(historical.events[0].action,'acknowledge-correction');
  const reopened=await caseAt(historical.replacementCaseId);
  assert.equal(reopened.statementId,fourthPair[0].id);assert.equal(reopened.previousCaseId,a.id);
  assert.equal(reopened.status,'open');assert.match(reopened.events[0].note,/reinstated the charge/);
  assert.equal((await caseAt(b.id)).replacementCaseId,null);
  await call('/cases/'+reopened.id,south,undefined,404);
  const {rows:[funds]}=await admin.query('SELECT (SELECT count(*)::int FROM gateway_payment_journal) AS payments,(SELECT count(*)::int FROM gateway_payment_refunds) AS refunds');
  assert.deepEqual(funds,{payments:0,refunds:0});
  await writeFile(join(dir,'result.json'),JSON.stringify({passed:true,schema:schemaVersion,
    upgrade:old?'75 to '+schemaVersion:'fresh schema',historicalPrematureClosuresObserved:old?2:0,originalDisputes:3,
    omittedDisputesKeptOpen:2,ordinarySuccessorsVerified:1,returnedChargeRequiresFreshFinanceDecision:true,
    namedClosures:decisions,chargeReinstatedAfterClosure:{caseId:reopened.id,priorCaseId:a.id,statementId:reopened.statementId,status:reopened.status,history:reopened.events},
    otherTenantStatus:404,operationsStatus:403,staleReviewStatus:409,
    repeatedAcknowledgementsCreatedEvents:0,data:'synthetic supplier-only records',browser:Boolean(values['playwright-module']),
    humanParticipants:0,realFunds:false,...funds},null,2)+'\n',{flag:'wx'});
  console.log('Verified disputed withdrawals, reappearing charges, scoped acknowledgements and immutable case history.');
}finally{await app?.close();await runtime?.end();await admin?.end();await cluster?.close();await events.close();}
