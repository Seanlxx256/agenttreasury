import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {open} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {Pool} from 'pg';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {seedGateway} from '../dist/src/seed.js';
import {recordBillingTerms,importStatement} from '../dist/src/supplier-billing-store.js';
import {readAdvisoryRuns,runAdvisory} from '../dist/src/operator-advisory-runs.js';

const actor={role:'finance',operatorId:null,organizationId:'legacy',permissions:['read','open','accept']};
const configPlan={attempt:'durable-replay',planner:'model',model:'instrumented-policy',algorithm:'process-fault-test-v1'};
if(process.argv[2]==='--owned-test-child'){
  if(!process.send)throw new Error('The child requires a test parent');
  process.once('message',async({connection,parent})=>{
    const pool=new Pool(connection);
    try{await runAdvisory(pool,actor,parent,configPlan,undefined,async()=>{
      process.send({status:'durably-admitted'});await new Promise(()=>{});return {stop:'unexpected'};
    });}finally{await pool.end();}
  });
}else{
  const {values}=parseArgs({options:{output:{type:'string'}}});
  if(!values.output)throw new Error('Supply --output NEW.json');
  const final=await open(values.output,'wx'),events=await open(values.output+'.jsonl','wx').catch(async e=>{await final.close();throw e;});
  const record=async(type,info={})=>{await events.writeFile(JSON.stringify({type,utc:new Date().toISOString(),...info})+'\n');await events.sync();};
  let db,child,phase='fixture';
  const started=performance.now(),report={scope:'Owned local process and disposable PostgreSQL. Instrumented policy, synthetic purchase, no external gateway or wallet.',checks:{}};
  try{
    db=await operatorTestDatabase();const {pool}=db,payer='0x'+'7'.repeat(40),recipient='0x'+'8'.repeat(40),requestId=randomUUID();
    const seed=await seedGateway(pool,{origin:'https://fixture.invalid',payer,recipient});
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
      VALUES($1,'https://fixture.invalid/trace',$2,$3,$4,1000,$5,$6,'2025-01-05','reserved','2025-01-05 00:00Z')`,
      [requestId,'0x'+'3'.repeat(64),payer,recipient,seed.merchantId,seed.taskId]);
    await recordBillingTerms(pool,actor,seed.merchantId,{version:'v1',clause:'Count executed units.',basis:'execution',unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00Z'});
    const statement=await importStatement(pool,actor,seed.merchantId,{reference:'jan',version:'v1',start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',
      lines:[{lineId:'L1',requestId,units:1,amount:'1000'}]});
    const parent={kind:'supplier-review',id:statement.review.id,subject:requestId};
    phase='claim';
    child=fork(fileURLToPath(import.meta.url),['--owned-test-child'],{stdio:['ignore','ignore','ignore','ipc'],execArgv:[]});
    const admitted=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Child did not acknowledge durable admission')),15000);
      child.once('message',m=>{clearTimeout(timer);if(m.status==='durably-admitted')resolve();else reject(new Error('Unexpected child acknowledgment'));});
      child.once('exit',()=>{clearTimeout(timer);reject(new Error('Child exited before admission'));});
    });
    const {host,port,user,password,database}=pool.options;
    child.send({connection:{host,port,user,password,database},parent});await admitted;await record('child-durably-admitted');
    const exited=new Promise((resolve,reject)=>child.once('exit',(_code,signal)=>signal==='SIGKILL'?resolve():reject(new Error('Unexpected child exit'))));
    child.kill('SIGKILL');await exited;child=undefined;await record('owned-child-terminated');
    phase='wait-for-real-expiry';
    let executed=0;
    const resume=()=>runAdvisory(pool,actor,parent,configPlan,undefined,async()=>{executed++;return {stop:'finished',record:'recovered synthetic investigation'};});
    const immediate=await resume();assert.equal(immediate.run.status,'running');assert.equal(executed,0);
    const {rows:[lease]}=await pool.query('SELECT lease_until AS until FROM operator_advisory_runs WHERE id=$1',[immediate.run.id]);
    const waitStart=performance.now();let polls=0;
    for(;;){
      const {rows:[status]}=await pool.query('SELECT lease_until<=clock_timestamp() AS expired FROM operator_advisory_runs WHERE id=$1',[immediate.run.id]);
      if(status.expired)break;
      assert.ok(performance.now()-waitStart<110000,'Lease did not expire within the drill limit');
      if(polls++%10===0)await record('waiting-on-original-lease',{poll:polls,until:lease.until});
      await delay(1000);
    }
    report.observedWaitMs=Math.round(performance.now()-waitStart);phase='resume';
    const recovered=await resume();assert.equal(recovered.run.id,immediate.run.id);assert.equal(recovered.run.generation,2);assert.equal(recovered.run.status,'completed');
    assert.equal((await resume()).run.id,recovered.run.id);assert.equal(executed,1);
    const history=(await readAdvisoryRuns(pool,actor,parent)).items[0].history;
    assert.deepEqual(history.map(h=>[h.generation,h.event]),[[1,'claimed'],[1,'expired'],[2,'claimed'],[2,'completed']]);
    await assert.rejects(pool.query("UPDATE operator_advisory_runs SET result='{}' WHERE id=$1",[immediate.run.id]),{code:'23514'});
    const {rows:[money]}=await pool.query(`SELECT (SELECT count(*)::int FROM gateway_payment_journal) AS posted,
      (SELECT count(*)::int FROM gateway_refund_requests) AS refunds,(SELECT budget_status FROM gateway_demo_purchases WHERE request_id=$1) AS budget`,[requestId]);
    assert.deepEqual(money,{posted:0,refunds:0,budget:'reserved'});
    await record('verified',{money,history});Object.assign(report,{status:'passed',checks:{sameAttempt:true,leaseExpiredNaturally:true,takeovers:1,
      originalExecutionSurvived:false,duplicateCompletion:false,immutableTerminalRecord:true,financialStatePreserved:true},money,history});
  }catch(e){process.exitCode=1;report.status='failed';report.failure={phase,message:String(e.message).slice(0,300)};await record('failure',report.failure);}
  finally{if(child)child.kill('SIGKILL');if(db)await db.close();report.durationMs=Math.round(performance.now()-started);
    await final.writeFile(JSON.stringify(report,null,2)+'\n');await final.sync();await final.close();await events.close();}
  console.log('Advisory crash drill '+report.status+'; '+report.durationMs+' ms');
}
