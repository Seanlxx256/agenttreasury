import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,open,stat,writeFile} from 'node:fs/promises';
import {createServer as httpServer} from 'node:http';
import {createServer} from 'node:net';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {parseArgs,promisify} from 'node:util';
import {Pool} from 'pg';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {captureIdentityCheckpoint,reconcileRestoredIdentities} from '../dist/src/operator-recovery-checkpoint.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {gatewayNetworkConfig} from '../dist/src/gateway-x402.js';
import {runtimeUsers} from '../dist/src/provision-pilot-runtime.js';
import {probePilotModel} from './compose-model-probe.mjs';

const {values}=parseArgs({options:{runtime:{type:'string'},output:{type:'string'},seconds:{type:'string',default:'0'},'interval-ms':{type:'string',default:'30000'}}});
const seconds=Number(values.seconds),interval=Number(values['interval-ms']);
assert.ok(values.runtime&&values.output&&Number.isInteger(seconds)&&seconds>=0&&seconds<=14400&&Number.isInteger(interval)&&interval>=200&&interval<=60000);
const runtime=resolve(values.runtime),out=resolve(values.output),exec=promisify(execFile);
for(const name of ['.env','dist/test','node_modules/embedded-postgres'])assert.equal(await stat(join(runtime,name)).then(()=>true,()=>false),false);
await stat(join(runtime,'dist/src/server.js'));await mkdir(out,{recursive:false});
const events=await open(join(out,'events.jsonl'),'wx'),observations=await open(join(out,'samples.jsonl'),'wx');
const log=(event,data={})=>events.writeFile(JSON.stringify({at:new Date().toISOString(),event,...data})+'\n');
const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const secret=()=>randomBytes(32).toString('hex');
const processes=new Set(),envBase={PATH:process.env.PATH,TMPDIR:process.env.TMPDIR??'/tmp',NODE_ENV:'production',GATEWAY_NETWORK:'arcTestnet'};
let testDb,admin,rpc,fixture;
async function portProbe(port=0){
  const probe=createServer();await new Promise((ok,no)=>probe.once('error',no).listen(port,'127.0.0.1',ok));
  const chosen=probe.address().port;await new Promise(ok=>probe.close(ok));return chosen;
}
async function until(predicate,name,ms=22000){
  const start=performance.now();
  while(performance.now()-start<ms){if(await predicate())return;await delay(120);}
  throw new Error('Timed out waiting for '+name);
}
function processFor(script,env,cwd=runtime){
  const child=spawn(process.execPath,[script],{cwd,env:{...envBase,...env},stdio:['ignore','pipe','pipe']});
  let tail='';
  const accept=data=>{tail=(tail+String(data)).slice(-8192);};child.stdout.on('data',accept);child.stderr.on('data',accept);
  const exited=new Promise(ok=>{child.once('exit',(code,signal)=>ok({code,signal}));child.once('error',error=>ok({error:error.code}));});
  const handle={child,tail:()=>tail,stop:async()=>{
    if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
    await Promise.race([exited,delay(15000,null,{ref:false}).then(()=>{throw new Error('Timed out stopping a run-owned process');})]);
    processes.delete(handle);
  }};
  processes.add(handle);return handle;
}
async function modelUp(){
  await portProbe(11434);
  fixture=processFor(resolve('.github/model-fixture.mjs'),{},process.cwd());
  await until(async()=>await fetch('http://127.0.0.1:11434/api/version').then(r=>r.json()).then(r=>r.version==='ci-transport-fixture').catch(()=>false),'owned transport fixture');
}
async function reachable(origin,path,status,token){
  return fetch(origin+path,{headers:token?{authorization:'Bearer '+token}:{},redirect:'error',signal:AbortSignal.timeout(1700)})
    .then(async r=>{await r.arrayBuffer();return r.status===status;}).catch(()=>false);
}
try{
  testDb=await operatorTestDatabase();
  const root=testDb.pool,dbName='at_production_drill';
  await root.query('CREATE DATABASE '+dbName);
  const url=(user,password)=>'postgres://'+user+':'+password+'@127.0.0.1:'+root.options.port+'/'+dbName;
  const owner=url(root.options.user,root.options.password);
  admin=new Pool({connectionString:owner});
  const passwords={api:secret(),gateway:secret(),balance:secret()};
  const migrateEnv={...envBase,DATABASE_URL:owner,OPS_API_DB_PASSWORD:passwords.api,OPS_GATEWAY_DB_PASSWORD:passwords.gateway,OPS_BALANCE_DB_PASSWORD:passwords.balance};
  const provision=()=>exec(process.execPath,['dist/src/provision-pilot-runtime.js'],{cwd:runtime,env:migrateEnv,timeout:60000});
  await provision();await provision();await log('migration-and-role-provisioning-replayed');
  const port=await portProbe(),origin='http://127.0.0.1:'+port,financeToken=secret(),opsToken=secret();
  const checkpoint=await captureIdentityCheckpoint(admin),pin=evidenceDigest(checkpoint);
  const methods={},chainId=gatewayNetworkConfig('arcTestnet').chainConfig.id;
  rpc=httpServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    function response(q){
      methods[q.method]=(methods[q.method]??0)+1;
      const block={number:'0xa',hash:'0x'+'a'.repeat(64),timestamp:'0x1',transactions:[]};
      const results={eth_chainId:'0x'+chainId.toString(16),eth_getBlockByNumber:block,eth_getLogs:[],eth_call:'0x'+'0'.repeat(64)};
      return Object.hasOwn(results,q.method)?{jsonrpc:'2.0',id:q.id,result:results[q.method]}:
        {jsonrpc:'2.0',id:q.id,error:{code:-32601,message:'Unsupported fixture operation'}};
    }
    try{const q=JSON.parse(raw);res.setHeader('content-type','application/json');res.end(JSON.stringify(Array.isArray(q)?q.map(response):response(q)));}
    catch{res.writeHead(400);res.end();}
  });
  await new Promise(ok=>rpc.listen(0,'127.0.0.1',ok));
  const common={OPERATOR_RECOVERY_REQUIRED_PIN:pin};
  const launch=(kind,script,options)=>processFor('dist/src/'+script+'.js',{...common,...options,DATABASE_URL:url(runtimeUsers[kind],passwords[kind])});
  const api=()=>launch('api','server',{HOST:'127.0.0.1',PORT:String(port),WORK_ITEM_REQUIRE_NAMED_WRITES:'true',OPS_SHARED_READ_SCOPE:'aggregate',
    SUPPLIER_CONTRACT_MODEL:'ci-pilot-fixture',FINANCE_APPROVAL_TOKEN:financeToken,GATEWAY_OPERATIONS_TOKEN:opsToken});
  let server=api();
  const worker=launch('gateway','settle-gateway',{});
  const balance=launch('balance','scan-gateway-balances',{GATEWAY_SCAN_PAYER:'0x'+'6'.repeat(40),GATEWAY_SCAN_INTERVAL_MS:'30000',
    ARC_TESTNET_RPC_URL:'http://127.0.0.1:'+rpc.address().port});
  await until(()=>reachable(origin,'/health/ready',503),'pinned API waiting');
  await until(()=>worker.tail().includes('worker_waiting_for_identity_recovery')&&balance.tail().includes('worker_waiting_for_identity_recovery'),'both workers waiting');
  assert.deepEqual(methods,{});assert.equal((await admin.query('SELECT 1 FROM gateway_worker_health')).rowCount,0);
  await log('gate-blocked-api-and-two-workers',{downstreamRpcCalls:0});
  await reconcileRestoredIdentities(admin,checkpoint,pin,checkpoint.capturedAt,true);
  await until(()=>reachable(origin,'/health/ready',200),'ready API');
  await until(async()=>Number((await admin.query("SELECT count(*) AS n FROM gateway_worker_health WHERE last_success_at IS NOT NULL")).rows[0].n)===2,'two successful worker heartbeats');
  await log('three-non-owner-processes-admitted');
  await modelUp();await save('ready',await probePilotModel(admin,origin,'ready'));
  await fixture.stop();fixture=undefined;await save('outage',await probePilotModel(admin,origin,'outage'));
  await modelUp();await save('recovered',await probePilotModel(admin,origin,'recovered'));
  const allowed=await manageWorkItemOperator(admin,['rotate','compose-model-reviewer']);
  await manageWorkItemOperator(admin,['create-org','neighbor']);
  const other=await manageWorkItemOperator(admin,['create','neighbor-observer','operations','read','neighbor']);
  const path='/finance/operations/supplier-billing/statements',id=(await admin.query('SELECT id::text FROM supplier_statements')).rows[0].id;
  const started=performance.now();let rounds=0,restarts=0;
  do{
    const round=performance.now();
    if(rounds&&rounds%12===0){
      await server.stop();assert.ok(!await reachable(origin,'/health/ready',200));
      server=api();await until(()=>reachable(origin,'/health/ready',200),'API restart');restarts++;
      await log('planned-api-restart',{round:rounds});
    }
    const checks=await Promise.all([reachable(origin,path+'/'+id,200,allowed),reachable(origin,path+'/'+id,404,other),
      reachable(origin,path+'/'+id,403,financeToken),reachable(origin,'/finance/operations/metrics',200,opsToken)]);
    assert.deepEqual(checks,[true,true,true,true]);
    const {rows:[money]}=await admin.query(`SELECT (SELECT count(*) FROM gateway_payment_journal)::int AS payments,
      (SELECT count(*) FROM gateway_payment_refunds)::int AS refunds`);
    assert.deepEqual(money,{payments:0,refunds:0});rounds++;
    await observations.writeFile(JSON.stringify({utc:new Date().toISOString(),rounds,restarts,checks,money,durationMs:Math.round(performance.now()-round)})+'\n');
    await observations.sync();
    const remaining=started+seconds*1000-performance.now();
    if(remaining>0)await delay(Math.max(0,Math.min(interval-(performance.now()-round),remaining)));
  }while(performance.now()-started<seconds*1000);
  const readers=(await admin.query("SELECT DISTINCT usename FROM pg_stat_activity WHERE datname=$1 AND usename LIKE 'at_pilot_%' ORDER BY usename",[dbName])).rows.map(r=>r.usename);
  const health=(await admin.query('SELECT worker,consecutive_failures,failure_count FROM gateway_worker_health ORDER BY worker')).rows;
  assert.equal(health.length,2);assert.ok(health.every(h=>Number(h.consecutive_failures)===0&&Number(h.failure_count)===0));
  assert.ok(methods.eth_chainId>0&&methods.eth_getBlockByNumber>0&&methods.eth_call>0);
  const result={passed:true,platform:process.platform,node:process.version,mode:'native production-layout processes and loopback fixtures',
    schema:(await admin.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n,
    roles:runtimeUsers,connectedAtLastSample:readers,secondsRequested:seconds,secondsObserved:Math.round((performance.now()-started)/1000),
    rounds,restarts,workerHealth:health,rpcMethods:methods,model:'protocol fixture, no weights',humanParticipants:0,realFunds:false};
  await save('result',result);await log('finished',{rounds,restarts});console.log('Production-layout pilot passed.');
}catch(error){
  await log('failed',{error:String(error.message).replace(/postgres:\/\/\S+/g,'[database URL omitted]').slice(0,300)});
  throw error;
}finally{
  await Promise.allSettled([...processes].map(p=>p.stop()));
  if(rpc)await new Promise(ok=>rpc.close(ok));
  await admin?.end();await testDb?.close();await events.close();await observations.close();
}
