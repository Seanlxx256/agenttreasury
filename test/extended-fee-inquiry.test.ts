import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {seedGateway} from '../src/seed.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {verifySupplierHandoff} from '../src/verify-supplier-handoff.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('opt-in source routing recovers actual meter discrepancies in a conditional review, supports data handoff and withholds money',async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  const old=process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE;
  process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE='extended';
  t.after(async()=>{if(old===undefined)delete process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE;else process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE=old;await app.close();await db.close();});
  const org='source-choice',payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  await manageWorkItemOperator(pool,['create-org',org]);
  const token=await manageWorkItemOperator(pool,['create','source-auditor','finance','read,open,accept,collect-evidence,follow-up',org]);
  const d=await seedGateway(pool,{origin:'https://inquiry.invalid',payer,recipient,organizationId:org}),requestId=randomUUID();
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,payer,recipient,nonce,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://inquiry.invalid/item',$2,$3,$4,100,$5,$6,'2025-01-12','reserved','2025-01-12')`,[requestId,payer,recipient,'0x'+'5'.repeat(64),d.merchantId,d.taskId]);
  const base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+d.merchantId;
  async function api(path:string,body?:object){
    const r=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
    assert.ok([200,201].includes(r.statusCode),r.body);return r.json();
  }
  const clause='Quantity of input characters determines eligibility for a rebate review.';
  await api(vendor+'/terms',{basis:'execution',unitPrice:'100',version:'v1',effectiveFrom:'2025-01-01T00:00:00Z',clause:'Contract base.',
    qualifications:[{id:'extra',text:'Check the number of characters processed.'}],source:{reference:'contract',text:'Contract base.\nCheck the number of characters processed.'}});
  const statement=await api(vendor+'/statements',{reference:'fee',version:'v1',start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',
    lines:[{lineId:'L1',requestId,amount:'100',units:1,note:clause}]});
  const path=base+'/statements/'+statement.id;
  const src={requestId,coverage:'complete',unit:'source-code-point',revision:1,observedAt:'2025-01-13T00:00:00Z'};
  for(const [party,count] of [['buyer','10'],['merchant','11']])await api(vendor+'/quantity-readings',{...src,party,sourceRef:party+'/meter',entries:[{key:'k',quantity:count}]});
  const v=await api(path+'/reviews',{}),target=path+'/reviews/'+v.id+'/items/'+requestId;
  const run=(await api(target+'/investigations',{attempt:'extended-review',planner:'rules'})).run;
  assert.equal(run.algorithm,'contract-evidence-source-routing-v3-rules');assert.equal(run.result.recommendation.question,'usage-quantity');
  assert.equal(run.result.recommendation.outcome,'review-conflicting-sources');assert.equal(run.result.amountDecision,'withheld');
  assert.equal(run.result.observations.at(-1).data.contractUnitVerified,false);assert.equal(v.report.items[0].expected,null);
  const receipt=await api(target+'/handoffs',{attempt:'pin',advisoryId:run.id});
  const proof=await verifySupplierHandoff(await api(base+'/handoffs/'+receipt.receipt.id),receipt.receiptSha256);
  assert.equal(proof.verifiedSourceRecords,2);assert.equal(proof.groundedObservations,3);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,0);
});
