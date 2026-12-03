import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectInvestigationSnapshot} from '../src/gateway-investigation-run.js';
import {workItemComparisons,workItemEvidence} from '../src/gateway-work-item-evidence.js';
import {operatorTestDatabase} from './operator-test-database.js';
import {seedGateway} from '../src/seed.js';

test('money evidence handles address casing, bad payer bindings and historical disagreements outside the polling window',{timeout:60_000},async t=>{
  const db=await operatorTestDatabase();t.after(db.close);const {pool}=db;
  const payer='0x'+'ab'.repeat(20),recipient='0x'+'bc'.repeat(20),nonce='0x'+'cd'.repeat(32),hash='0x'+'aa'.repeat(32);
  const task=await seedGateway(pool,{origin:'https://vendor.example',payer,recipient}),id=randomUUID();
  const upper=(s:string)=>'0x'+s.slice(2).toUpperCase();
  const authorization={from:upper(payer),to:upper(recipient),value:'1000',nonce:upper(nonce),validAfter:'0',validBefore:'9999999999'};
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,payer,recipient,nonce,amount_units,budget_day,budget_status,merchant_id,
    task_id,signing_authorization) VALUES($1,'https://vendor.example/trace',$2,$3,$4,1000,current_date,'spent',$5,$6,$7)`,
    [id,payer,recipient,nonce,task.merchantId,task.taskId,JSON.stringify(authorization)]);
  await pool.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount) VALUES($1,$2,$3,1000)',[id,'transfer-a',hash]);
  async function observation(transfer:string){
    const {rows:[o]}=await pool.query("INSERT INTO gateway_payment_observations(request_id,source,evidence) VALUES($1,'worker',$2) RETURNING id::text",
      [id,JSON.stringify({status:'charged',id:transfer,txHash:upper(hash)})]);return o.id;
  }
  await observation('transfer-a');
  const snapshot=await collectInvestigationSnapshot(pool,id),read=workItemEvidence(snapshot);
  assert.deepEqual((await read('authorization')).status,'ok');assert.equal((await read('gateway')).status,'ok');
  assert.equal((await read('journal')).status,'ok');assert.equal(workItemComparisons(snapshot).find(r=>r.subject==='recipient')?.status,'equal');
  const before=await observation('other-transfer');
  for(let i=0;i<12;i++)await observation('transfer-a');
  const conflict=await collectInvestigationSnapshot(pool,id);
  assert.ok(conflict.records.observations.some(o=>o.id===before));assert.ok(conflict.records.observations.length<=14);
  assert.equal((await workItemEvidence(conflict)('gateway')).status,'unavailable');
  await pool.query('UPDATE gateway_demo_purchases SET signing_authorization=$2 WHERE request_id=$1',[id,JSON.stringify({...authorization,from:recipient})]);
  const invalid=workItemEvidence(await collectInvestigationSnapshot(pool,id));
  assert.equal((await invalid('authorization')).status,'unavailable');assert.equal((await invalid('journal')).status,'unavailable');
});
