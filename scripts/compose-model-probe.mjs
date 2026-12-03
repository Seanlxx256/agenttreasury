import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';

// This file can also be passed on stdin to the migration image in an empty CI project.
const built=name=>import(pathToFileURL(resolve('dist/src/'+name+'.js')).href);
const org='compose-model-smoke',operator='compose-model-reviewer';
const payer='0x'+'4'.repeat(40),recipient='0x'+'5'.repeat(40);

export async function probePilotModel(pool,origin,phase) {
  assert.ok(['ready','outage','recovered','invalid'].includes(phase));
  assert.ok(/^http:\/\/(?:127\.0\.0\.1:[0-9]+|api:3000)$/.test(origin));
  const {manageWorkItemOperator}=await built('work-item-operator-cli');
  const {seedGateway}=await built('seed');
  const {rows:[counts]}=await pool.query(`SELECT
    (SELECT count(*) FROM agents)::int AS agents,
    (SELECT count(*) FROM work_item_operators)::int AS operators,
    (SELECT count(*) FROM work_item_organizations WHERE id NOT IN ('legacy',$1))::int AS others`,[org]);
  assert.deepEqual(counts,{agents:phase==='ready'?0:1,operators:phase==='ready'?0:1,others:0},'Use a fresh disposable instance');
  let token;
  if(phase==='ready'){
    await manageWorkItemOperator(pool,['create-org',org]);
    token=await manageWorkItemOperator(pool,['create',operator,'finance','read,open,accept,collect-evidence',org]);
    const {taskId,merchantId}=await seedGateway(pool,{origin:'https://probe.invalid',payer,recipient,organizationId:org});
    await pool.query(`INSERT INTO gateway_demo_purchases
      (request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
      VALUES($1,'https://probe.invalid/resource',$2,$3,$4,1000,$5,$6,'2025-04-03','spent','2025-04-03T10:00:00Z')`,
      [randomUUID(),'0x'+'c'.repeat(64),payer,recipient,merchantId,taskId]);
  }else{
    const owner=await pool.query('SELECT organization_id FROM work_item_operators WHERE operator_id=$1',[operator]);
    assert.equal(owner.rows[0]?.organization_id,org);
    token=await manageWorkItemOperator(pool,['rotate',operator]);
  }
  const {rows:[purchase]}=await pool.query('SELECT request_id AS request,merchant_id AS merchant FROM gateway_demo_purchases WHERE payer=$1',[payer]);
  const base='/finance/operations/supplier-billing';
  async function api(path,body,expected=200) {
    const res=await fetch(origin+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(65000)});
    assert.equal(res.status,expected,path);return res.json();
  }
  if(phase==='ready'){
    const vendor=base+'/merchants/'+purchase.merchant;
    const clause='Retry handling depends on the service qualifications.';
    const qualification='Connector: A repeated booking is separately billable only if the provider discarded its original operation key.';
    await api(vendor+'/terms',{version:'test',unitPrice:'1000',basis:'execution',effectiveFrom:'2025-04-01T00:00:00Z',
      clause,qualifications:[{id:'p1',text:qualification}],source:{reference:'synthetic-contract',text:clause+'\n'+qualification},
      investigationProfile:'extended'},201);
    await api(vendor+'/statements',{reference:'model-smoke',version:'test',start:'2025-04-01T00:00:00Z',end:'2025-05-01T00:00:00Z',
      lines:['first','retry'].map(lineId=>({lineId,requestId:purchase.request,units:1,amount:'1000',note:'Connector billing after a repeated operation.'}))},201);
  }
  const {rows:[line]}=await pool.query(`SELECT r.id AS review,s.id AS statement FROM supplier_statements s
    JOIN supplier_statement_reviews r ON r.statement_id=s.id WHERE s.organization_id=$1 AND s.reference='model-smoke'`,[org]);
  const path=base+'/statements/'+line.statement+'/reviews/'+line.review+'/items/'+purchase.request+'/investigations';
  const {run}=await api(path,{planner:'model',attempt:'model-'+phase},201);
  if(phase==='outage'||phase==='invalid'){
    assert.equal(run.status,'failed');assert.equal(run.result.stop,phase==='outage'?'unavailable':'invalid-choice');assert.equal(run.result.recommendation,null);
    const {run:fallback}=await api(path,{planner:'rules',attempt:'rules-'+phase},201);
    assert.equal(fallback.status,'completed');assert.equal(fallback.result.modelInvoked,false);
  }else{
    assert.equal(run.status,'completed');assert.equal(run.result.modelInvoked,true);
    assert.ok(run.result.recommendation?.citations?.length);
  }
  assert.equal(run.result.amountDecision,'withheld');
  const {run:duplicate}=await api(path,{planner:'model',attempt:'model-'+phase},200);
  assert.equal(duplicate.id,run.id);assert.equal(duplicate.status,run.status);
  const {rows:[money]}=await pool.query(`SELECT (SELECT count(*) FROM gateway_payment_journal)::int AS payments,
    (SELECT count(*) FROM gateway_payment_refunds)::int AS refunds,(SELECT count(*) FROM supplier_statement_decisions)::int AS "feeDecisions"`);
  assert.deepEqual(money,{payments:0,refunds:0,feeDecisions:0});
  assert.equal((await fetch(origin+'/health/ready')).status,200);
  return {phase,status:run.status,stop:run.result.stop,runId:run.id,modelInvoked:run.result.modelInvoked,
    question:run.result.recommendation?.question??null,duplicatePreserved:true,rulesAvailable:['outage','invalid'].includes(phase)?true:undefined,money};
}

if(process.argv[1]==='-'){
  assert.equal(process.env.PILOT_SMOKE_ALLOW_SYNTHETIC,'yes');
  assert.equal(process.env.GATEWAY_NETWORK,'arcTestnet');
  const db=new URL(process.env.DATABASE_URL);
  assert.equal(db.host,'postgres:5432');assert.equal(db.username,'agenttreasury');assert.equal(db.pathname,'/agenttreasury');
  const pool=new Pool({connectionString:db.href});
  try{console.log(JSON.stringify(await probePilotModel(pool,'http://api:3000',process.env.PILOT_SMOKE_PHASE)));}
  finally{await pool.end();}
}
