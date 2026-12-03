import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {buildApp} from '../src/app.js';
import {seed,seedGateway} from '../src/seed.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {provisionPilotRuntime,runtimeUsers} from '../src/provision-pilot-runtime.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('named refund reviewers approve only their organization and rail, separately from investigation and broadcasting',async t=>{
  const db=await operatorTestDatabase(),admin=db.pool;
  const passwords={api:randomBytes(24).toString('hex'),gateway:randomBytes(24).toString('hex'),balance:randomBytes(24).toString('hex')};
  await provisionPilotRuntime(admin,passwords);
  const pool=new Pool({host:admin.options.host,port:admin.options.port,database:admin.options.database,user:runtimeUsers.api,password:passwords.api});
  const shared=randomUUID(),app=buildApp(pool,false,undefined,shared,false,randomUUID());
  t.after(async()=>{await app.close();await pool.end();await db.close();});
  const org='finance-east';await manageWorkItemOperator(admin,['create-org',org]);
  const reviewer=(await manageWorkItemOperator(admin,['create','cash-reviewer','finance','read,approve-refund',org]))!;
  const wrong=(await manageWorkItemOperator(admin,['create','legacy-reviewer','finance','read,approve-refund','legacy']))!;
  const ordinary=(await manageWorkItemOperator(admin,['create','invoice-reviewer','finance','read,open,accept',org]))!;
  const service=(await manageWorkItemOperator(admin,['create-service','service-research',org,'read,open',new Date(Date.now()+3600000).toISOString()]))!;
  await assert.rejects(manageWorkItemOperator(admin,['create-service','service-privileged',org,'read,approve-refund',new Date(Date.now()+3600000).toISOString()]));
  const req=async(path:string,token:string,payload:object,expected:number,headers:Record<string,string>={})=>{
    const r=await app.inject({url:path,method:'POST',headers:{authorization:'Bearer '+token,...headers},payload});
    assert.equal(r.statusCode,expected,r.body);return r.json();
  };
  const hash='0x'+'c'.repeat(64),payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  const gateway=await seedGateway(admin,{origin:'https://invalid.example',payer,recipient,organizationId:org});
  const ids=[randomUUID(),randomUUID()];
  await admin.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status)
    SELECT id,'https://invalid.example/trace','0x'||encode(sha256(convert_to(id::text,'utf8')),'hex'),$2,$3,1000,$4,$5,current_date,'spent'
    FROM unnest($1::uuid[]) id`,[ids,payer,recipient,gateway.merchantId,gateway.taskId]);
  await admin.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount) SELECT id,id::text,$2,1000 FROM unnest($1::uuid[]) id',[ids,hash]);
  await req('/gateway-purchases/'+ids[0]+'/refund-request',gateway.token,{reason:'Synthetic missing service.'},200);
  const prefix='/finance/operations/refund-reviews',path=prefix+'/gateway/'+ids[0],decision={decision:'APPROVED'};
  for(const denied of [ordinary,service,shared])await req(path,denied,decision,403);
  await req(path,wrong,decision,404);
  assert.equal((await req(path,reviewer,decision,200)).decidedBy,'cash-reviewer');
  await req(path,reviewer,decision,200);await req(path,reviewer,{decision:'DENIED'},409);
  await admin.query("INSERT INTO gateway_delivery_disputes(request_id,reason,evidence,raised_by) VALUES($1,'Synthetic dispute','{}',$2)",[ids[1],gateway.agentId]);
  const arbitration=prefix+'/gateway/'+ids[1]+'/dispute';
  await req(arbitration,wrong,{decision:'REFUND'},404);
  const adjudication=await req(arbitration,reviewer,{decision:'REFUND'},200);
  assert.equal(adjudication.status,'REFUND_APPROVED');assert.equal(adjudication.decidedBy,'cash-reviewer');
  await req(arbitration,reviewer,{decision:'REFUND'},200);
  await manageWorkItemOperator(admin,['revoke','cash-reviewer']);await req(path,reviewer,decision,401);
  const legacy=await seed(admin),key=randomUUID();
  const intent=await req('/payment-intents',legacy.token,{taskId:legacy.taskId,serviceId:legacy.serviceId,requestId:randomUUID()},201,{'idempotency-key':key});
  await admin.query(`UPDATE payment_intents SET status='SETTLED',quote='{}',signed_authorization='{}',transaction_hash=$2,settled_at=now() WHERE id=$1`,[intent.id,hash]);
  await admin.query(`INSERT INTO payment_journal(intent_id,network,asset,payer,transaction_hash,amount,settled_at)
    SELECT id,network,asset,$2,$3,amount,now() FROM payment_intents WHERE id=$1`,[intent.id,payer,hash]);
  await req('/payment-intents/'+intent.id+'/refund-request',legacy.token,{reason:'Synthetic missing delivery.'},200);
  assert.equal((await req(prefix+'/base/'+intent.id,wrong,{decision:'DENIED'},200)).decidedBy,'legacy-reviewer');
  const {rows:[audit]}=await admin.query(`SELECT
    (SELECT count(*)::int FROM audit_history WHERE actor IN ('cash-reviewer','legacy-reviewer') AND action LIKE '%.decided') AS decisions,
    (SELECT count(*)::int FROM operator_access_denials WHERE route LIKE '%/refund-reviews/%') AS denials,
    (SELECT count(*)::int FROM gateway_refund_authorizations) AS authorizations,
    (SELECT count(*)::int FROM gateway_payment_refunds) AS postings`);
  assert.deepEqual(audit,{decisions:3,denials:6,authorizations:0,postings:0});
});
