import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { reconcileDistribution,type DistributionInput } from '../src/distribution-review.js';
import { manageWorkItemOperator } from '../src/work-item-operator-cli.js';
import { operatorTestDatabase } from './operator-test-database.js';

const fixture=async()=>JSON.parse(await readFile('docs/examples/simulated-usdc-distribution.json','utf8')) as DistributionInput;

test('allocation reconciles exact units, ambiguous payment evidence and repeated exports independently of order',async()=>{
  const input=await fixture(),{report,sourceDigest}=reconcileDistribution(input);
  assert.deepEqual(report.totals,{poolUnits:'1000000',shares:'3',expected:'1000000',observed:'996709',attributed:'663334',
    unattributed:'42',recipientMismatch:'333333',disputedLogKeys:1,duplicateRecords:1,holderExceptions:2});
  assert.deepEqual(report.holders.map(r=>[r.expected,r.observed,r.status]),[['333334','333334','matched'],['333333','330000','underpaid'],['333333','0','missing-evidence']]);
  assert.equal(reconcileDistribution({...input,holders:input.holders.reverse(),transfers:input.transfers.reverse()}).sourceDigest,sourceDigest);
  const huge='999999999999999999999999999999999997';
  const big=reconcileDistribution({...input,holders:input.holders.map(r=>({...r,shares:huge})),poolUnits:huge,transfers:[]}).report;
  assert.equal(big.totals.expected,huge);
  const one={...input,holders:input.holders.map(h=>({...h,recipient:input.holders[0]!.recipient})),poolUnits:'1'};
  const t={...input.transfers[0]!,holderId:undefined,recipient:one.holders[0]!.recipient,amount:'8'};
  const shared=reconcileDistribution({...one,transfers:[t]}).report;
  assert.equal(shared.totals.unattributed,'8');assert.equal(shared.holders[0]!.expected,'1');
  assert.throws(()=>reconcileDistribution({...input,holders:[input.holders[0]!,input.holders[0]!]}),/DISTRIBUTION_INVALID_HOLDERS/);
});
test('finance reconciles synthetic distributions through ordinary API; imports and tenant reads are isolated',async t=>{
  const db=await operatorTestDatabase(),app=buildApp(db.pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const north='distro-north',south='distro-south';
  async function actor(org:string,role:'finance'|'operations'){
    return (await manageWorkItemOperator(db.pool,['create',org+'-'+role,role,'read,collect-evidence',org]))!;
  }
  for(const org of [north,south])await manageWorkItemOperator(db.pool,['create-org',org]);
  const finance=await actor(north,'finance'),ops=await actor(north,'operations'),other=await actor(south,'finance');
  const input=await fixture(),base='/finance/operations/distribution-reviews';
  const call=(token:string,url=base,body?:object)=>app.inject({method:body?'POST':'GET',url,headers:{authorization:'Bearer '+token},payload:body});
  const results=await Promise.all([call(finance,base,input),call(finance,base,{...input,transfers:input.transfers.slice().reverse()})]);
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,201],results[0]?.body);
  const id=results[0]!.json().id,path=base+'/'+id;
  assert.equal((await call(ops,path)).json().recordedBy,north+'-finance');
  assert.equal((await call(ops,base,input)).statusCode,403);
  assert.equal((await call(other,path)).statusCode,404);
  assert.equal((await call(other)).json().items.length,0);
  assert.equal((await call(finance,base,{...input,poolUnits:'2'})).statusCode,409);
  assert.equal((await call(finance,base,{...input,mode:'live'})).statusCode,400);
  assert.equal((await call(other,base,input)).statusCode,201);
  await assert.rejects(db.pool.query('UPDATE simulated_distribution_reviews SET reference=$1 WHERE id=$2',['changed',id]),{code:'23514'});
  for(const query of ['SELECT count(*)::int AS n FROM gateway_payment_journal','SELECT count(*)::int AS n FROM gateway_refund_requests']){
    assert.equal((await db.pool.query(query)).rows[0].n,0);
  }
});
