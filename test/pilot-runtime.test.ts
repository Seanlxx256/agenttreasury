import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { seedGateway } from '../src/seed.js';
import { manageWorkItemOperator } from '../src/work-item-operator-cli.js';
import { provisionPilotRuntime, runtimeUsers } from '../src/provision-pilot-runtime.js';
import { captureIdentityCheckpoint, reconcileRestoredIdentities } from '../src/operator-recovery-checkpoint.js';
import { evidenceDigest } from '../src/gateway-balance-evidence.js';
import {processGatewayReconciliation} from '../src/gateway-reconciliation-worker.js';
import {arcGatewayNetwork} from '../src/gateway-x402.js';
import { runGatewayBalanceScan } from '../src/gateway-balance-scanner.js';
import { operatorTestDatabase } from './operator-test-database.js';

async function until(check:()=>Promise<boolean>|boolean) {
  const start = Date.now();
  while (!await check()) {
    if (Date.now()-start>10_000) throw new Error('Timed out waiting for the expected worker state');
    await delay(40);
  }
}
async function stop(child:ChildProcess) {
  if (child.exitCode!==null || child.signalCode!==null) return;
  const ended=once(child,'exit');
  child.kill('SIGTERM');
  await ended;
}
test('isolated runtime accounts, shared write denial, and recovery admission for both workers', {timeout:45000}, async t=>{
  const db=await operatorTestDatabase(),admin=db.pool;
  const secrets={api:randomBytes(24).toString('hex'),gateway:randomBytes(24).toString('hex'),balance:randomBytes(24).toString('hex')};
  const endpoint=(kind:keyof typeof secrets)=>'postgres://'+runtimeUsers[kind]+':'+secrets[kind]+'@127.0.0.1:'+admin.options.port+'/postgres';
  const apiPool=new Pool({connectionString:endpoint('api')}),balance=new Pool({connectionString:endpoint('balance')});
  const gateway=new Pool({connectionString:endpoint('gateway')});
  const resources:ChildProcess[]=[];
  t.after(async()=>{await Promise.all(resources.map(stop));await Promise.all([apiPool.end(),balance.end(),gateway.end()]);await db.close();});
  await provisionPilotRuntime(admin,secrets);
  await provisionPilotRuntime(admin,secrets);
  for(const pool of [apiPool,gateway,balance]){
    const {rows:[access]}=await pool.query(`SELECT rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls AS elevated,
      has_table_privilege(current_user,'operator_recovery_applications','INSERT') AS can_admit,
      has_column_privilege(current_user,'work_item_operators','permissions','UPDATE') AS can_authorize
      FROM pg_roles WHERE rolname=current_user`);
    assert.deepEqual(access,{elevated:false,can_admit:false,can_authorize:false});
  }
  assert.equal((await balance.query("SELECT has_table_privilege(current_user,'gateway_payment_journal','INSERT') AS value")).rows[0].value,false);
  assert.equal((await apiPool.query("SELECT has_column_privilege(current_user,'gateway_payment_journal','amount','UPDATE') AS value")).rows[0].value,false);
  assert.equal((await gateway.query("SELECT has_table_privilege(current_user,'supplier_statements','SELECT') AS value")).rows[0].value,false);

  const payer='0x1111111111111111111111111111111111111111',recipient='0x2222222222222222222222222222222222222222';
  const org='pilot-runtime';
  await manageWorkItemOperator(admin,['create-org',org]);
  const token=await manageWorkItemOperator(admin,['create','pilot-person','finance','read,open,collect-evidence,accept',org]);
  const retired=await manageWorkItemOperator(admin,['create','pilot-retired','operations','read',org]);
  await manageWorkItemOperator(admin,['revoke','pilot-retired']);
  const seed=await seedGateway(admin,{origin:'https://supplier.invalid',payer,recipient,organizationId:org});
  const checkpoint=await captureIdentityCheckpoint(admin),pin=evidenceDigest(checkpoint);
  const previous=process.env.WORK_ITEM_REQUIRE_NAMED_WRITES,previousReads=process.env.OPS_SHARED_READ_SCOPE;
  process.env.OPS_SHARED_READ_SCOPE='aggregate';
  process.env.WORK_ITEM_REQUIRE_NAMED_WRITES='true';
  const shared=randomUUID();
  const app=buildApp(apiPool,false,undefined,shared,false,randomUUID(),undefined,pin);
  if(previous===undefined)delete process.env.WORK_ITEM_REQUIRE_NAMED_WRITES;else process.env.WORK_ITEM_REQUIRE_NAMED_WRITES=previous;
  if(previousReads===undefined)delete process.env.OPS_SHARED_READ_SCOPE;else process.env.OPS_SHARED_READ_SCOPE=previousReads;
  t.after(()=>app.close());
  const purchase=randomUUID();
  await admin.query("UPDATE research_tasks SET reserved=1000 WHERE id=$1",[seed.taskId]);
  await admin.query("INSERT INTO daily_spend(task_id,day,reserved) VALUES($1,current_date,1000)",[seed.taskId]);
  await admin.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://supplier.invalid/trace',$2,$3,$4,1000,$5,current_date,'reserved',now()-interval '10 minutes')`,[purchase,'0x'+'9'.repeat(64),payer,recipient,seed.taskId]);
  const launch=(file:string,kind:'gateway'|'balance')=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('../src/'+file+'.js',import.meta.url))],{env:{
      DATABASE_URL:endpoint(kind),GATEWAY_NETWORK:'arcTestnet',GATEWAY_SCAN_PAYER:payer,ARC_TESTNET_RPC_URL:'http://127.0.0.1:1',
      GATEWAY_SCAN_INTERVAL_MS:'1000',OPERATOR_RECOVERY_REQUIRED_PIN:pin},stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',data=>{output+=String(data);});child.stderr.on('data',data=>{output+=String(data);});
    resources.push(child);return {child,output:()=>output};
  };
  const settlement=launch('settle-gateway','gateway'),scanner=launch('scan-gateway-balances','balance');
  await until(()=>[settlement,scanner].every(w=>w.output().includes('worker_waiting_for_identity_recovery')));
  assert.equal((await app.inject('/health/ready')).statusCode,503);
  assert.equal((await app.inject('/health/live')).statusCode,200);
  assert.equal((await admin.query('SELECT 1 FROM gateway_worker_health')).rowCount,0);
  assert.equal((await admin.query('SELECT 1 FROM gateway_payment_observations')).rowCount,0);
  await reconcileRestoredIdentities(admin,checkpoint,pin,checkpoint.capturedAt,true);
  await until(async()=>(await admin.query("SELECT 1 FROM gateway_demo_purchases WHERE request_id=$1 AND budget_status='released'",[purchase])).rowCount===1);
  await until(()=>scanner.output().includes('worker_recovery_admitted'));
  await Promise.all(resources.map(stop));
  assert.equal((await admin.query('SELECT 1 FROM gateway_payment_observations WHERE request_id=$1',[purchase])).rowCount,1);
  assert.equal((await admin.query('SELECT reserved::text FROM daily_spend WHERE task_id=$1',[seed.taskId])).rows[0].reserved,'0');
  assert.equal((await app.inject('/health/ready')).statusCode,200);
  const url='/finance/session',header=(v:string)=>({authorization:'Bearer '+v});
  assert.equal((await app.inject({url,headers:header(retired!)})).statusCode,401);
  assert.equal((await app.inject({url,headers:header(token!)})).json().operatorId,'pilot-person');
  for(const url of ['/finance/session','/finance/payment-intents','/finance/gateway-purchases/'+purchase,'/finance/reconciliation-cases','/finance/operations/investigations']){
    const blocked=await app.inject({url,headers:header(shared)});
    assert.equal(blocked.statusCode,403,url);assert.equal(blocked.json().code,'NAMED_ORGANIZATION_IDENTITY_REQUIRED');
  }
  const metrics=await app.inject({url:'/finance/operations/metrics',headers:header(shared)});
  assert.equal(metrics.statusCode,200);assert.equal(metrics.body.includes(purchase),false);
  assert.equal(metrics.json().wallets,undefined);assert.equal(typeof metrics.json().walletCount,'number');
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM operator_access_denials WHERE reason='NAMED_ORGANIZATION_IDENTITY_REQUIRED' AND role='finance'")).rows[0].n,5);
  const legacy=await app.inject({method:'POST',url:'/finance/gateway-purchases/'+purchase+'/refund-decision',headers:header(shared),payload:{decision:'APPROVED'}});
  assert.equal(legacy.statusCode,403);
  assert.equal((await admin.query('SELECT 1 FROM gateway_refund_requests')).rowCount,0);
  const finance='/finance/operations/supplier-billing/merchants/'+seed.merchantId;
  const terms=await app.inject({method:'POST',url:finance+'/terms',headers:header(token!),payload:{basis:'execution',unitPrice:'10',version:'base',
    clause:'Ten units per operation.',effectiveFrom:'2025-01-01T00:00:00Z'}});
  assert.equal(terms.statusCode,201,terms.body);
  const postedId=randomUUID(),nonce='0x'+'8'.repeat(64),transferId=randomUUID();
  await admin.query('UPDATE research_tasks SET reserved=1000 WHERE id=$1',[seed.taskId]);
  await admin.query('UPDATE daily_spend SET reserved=1000 WHERE task_id=$1',[seed.taskId]);
  await admin.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,task_id,budget_day,budget_status,authorized_at,submitted_at)
    VALUES($1,'https://supplier.invalid/trace',$2,$3,$4,1000,$5,current_date,'reserved',now()-interval '1 minute',now())`,[postedId,nonce,payer,recipient,seed.taskId]);
  let queried=0;
  const provider:typeof fetch=async url=>{
    assert.equal(new URL(String(url)).searchParams.get('nonce'),nonce);queried++;
    return Response.json({transfers:[{id:transferId,status:'confirmed',nonce,fromAddress:payer,toAddress:recipient,
      token:'USDC',sendingNetwork:arcGatewayNetwork,recipientNetwork:arcGatewayNetwork,amount:'1000',txHash:'0x'+'a'.repeat(64)}]});
  };
  const claims=await Promise.all([processGatewayReconciliation(gateway,provider),processGatewayReconciliation(gateway,provider)]);
  assert.equal(claims.filter(Boolean).length,1);assert.equal(queried,1);
  assert.deepEqual((await admin.query('SELECT transfer_id,amount::text FROM gateway_payment_journal WHERE request_id=$1',[postedId])).rows,
    [{transfer_id:transferId,amount:'1000'}]);
  assert.deepEqual((await admin.query('SELECT reserved::text,spent::text FROM daily_spend WHERE task_id=$1',[seed.taskId])).rows,
    [{reserved:'0',spent:'1000'}]);
  const scan=await runGatewayBalanceScan(balance,{network:'arcTestnet',finalized:async()=>10n,
    totalBalance:async()=>0n,receiptBlock:async()=>null,blockHash:async n=>'0x'+String(n).padStart(64,'0') as `0x${string}`,
    movements:async()=>({burns:[],batches:[],deposits:[],withdrawals:[]})},'0x3333333333333333333333333333333333333333');
  assert.equal(scan.status,'matched');
});
