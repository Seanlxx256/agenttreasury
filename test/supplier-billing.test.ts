import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { seedGateway } from '../src/seed.js';
import { manageWorkItemOperator } from '../src/work-item-operator-cli.js';
import { investigateFee,ruleFeeInvestigator } from '../src/supplier-fee-investigation.js';
import { reconcileUsage,type BillingTerms,type BuyerPurchase,type UsageLine } from '../src/supplier-billing.js';
import { operatorTestDatabase } from './operator-test-database.js';

const base='/finance/operations/supplier-billing';
const terms:BillingTerms={version:'delivery-v1',basis:'successful-delivery',unitPrice:'1000',clause:'Charge each successful delivery once.',
  effectiveFrom:'2025-01-01T00:00:00.000Z'};
const sample:BuyerPurchase={requestId:'001',authorizedAt:'2025-01-10T00:00:00Z',taskId:'task',authorizedAmount:'1000',budgetStatus:'spent',
  paid:'1000',transferId:'transfer',batchHash:'batch',refunded:null,refundHash:null,delivered:true,commitment:true,sellerStored:true,dispute:null,evidence:[]};
const usage:UsageLine[]=['line-a','line-b'].map(lineId=>({lineId,requestId:sample.requestId,units:1,amount:'1000'}));

test('identical records under two terms require different independent evidence, and unsupported fee opinions cannot pass',async()=>{
  for (const basis of ['execution','successful-delivery'] as const) {
    const contract={...terms,basis};
    const [row]=reconcileUsage(contract,usage,[sample]).items;
    assert.equal(row!.expected,null);assert.equal(row!.verifiedMinimum,basis==='execution'?'0':'1000');
    const result=await investigateFee('1',contract,row!);
    assert.equal(result.recommendation!.outcome,basis==='execution'?'ask-execution':'ask-delivery');
    assert.equal(result.observations.at(-1)?.tool,basis==='execution'?'execution-log':'delivery-receipt');
    const early=await investigateFee('1',contract,row!,async()=>({decision:{action:'finish',outcome:'accept-match',citations:[]}}));
    assert.equal(early.stop,'unsupported-finish');assert.equal(early.recommendation,null);
    const invalid=await investigateFee('1',contract,row!,async()=>({decision:{action:'read',tool:'transfer-funds'}}));
    assert.equal(invalid.stop,'invalid-choice');
    const cancel=new AbortController();cancel.abort();
    assert.equal((await investigateFee('1',contract,row!,ruleFeeInvestigator,cancel.signal)).stop,'cancelled');
  }
});

test('billing snapshots distinguish known zero, missing, contradictory, and conflicting unit prices, using exact integer totals',()=>{
  const proof={id:'1',kind:'delivery-receipt' as const,coverage:'complete' as const,revision:1,sourceRef:'receipts',sourceDigest:'a'.repeat(64),observedAt:sample.authorizedAt,entries:['receipt1']};
  const calculate=(purchase:BuyerPurchase,lines=usage)=>reconcileUsage(terms,lines,[purchase]).items[0]!;
  assert.equal(calculate({...sample,evidence:[proof]}).status,'overbilled');
  assert.equal(calculate({...sample,evidence:[{...proof,entries:[]}]}).status,'conflicting-evidence');
  assert.equal(calculate({...sample,delivered:false,commitment:null,evidence:[{...proof,entries:[]}]}).expected,'0');
  assert.equal(calculate({...sample,evidence:[proof]},[{...usage[0]!,units:2}]).status,'conflicting-evidence');
  assert.equal(calculate(sample,[{...usage[0]!,amount:'0'}]).status,'underbilled');
  assert.equal(reconcileUsage(terms,[{...usage[0]!,amount:'9999999999999999999999999999'}],[]).totals.billed,'9999999999999999999999999999');
});

test('100-line statement workflow reconciles posted USDC, invoices and delivery, preserves revision history and tenant isolation',{timeout:60_000},async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  async function organization(name:string) {
    await manageWorkItemOperator(pool,['create-org',name]);
    const ops=(await manageWorkItemOperator(pool,['create',name+'-ops','operations','read,open,collect-evidence,follow-up,escalate',name]))!;
    const finance=(await manageWorkItemOperator(pool,['create',name+'-fin','finance','read,open,accept,assign,collect-evidence,follow-up,escalate',name]))!;
    const seed=await seedGateway(pool,{origin:'https://vendor.example',payer,recipient,organizationId:name});
    return {...seed,ops,finance};
  }
  const a=await organization('payer-a'),b=await organization('payer-b');assert.equal(a.merchantId,b.merchantId);
  const vendor=base+'/merchants/'+a.merchantId;
  const call=(url:string,token:string,payload?:object)=>app.inject({url,method:payload?'POST':'GET',headers:{authorization:'Bearer '+token},payload});
  async function check(url:string,token:string,payload:object|undefined,status:number) {
    const r=await call(url,token,payload);assert.equal(r.statusCode,status,r.body.slice(0,600));return r.json();
  }
  async function purchase(org:typeof a,paid:boolean,delivered:boolean) {
    const id=randomUUID(),hash='0x'+randomBytes(32).toString('hex');
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,task_id,budget_day,budget_status,
      merchant_id,authorized_at,delivery,commitment_satisfied) VALUES($1,'https://vendor.example/report',$2,$3,$4,1000,$5,'2025-01-10',$6,$7,
      '2025-01-10 10:00Z',$8,$9)`,[id,hash,payer,recipient,org.taskId,paid?'spent':'reserved',org.merchantId,delivered?'{}':null,delivered?true:null]);
    if (paid) await pool.query("INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,1000,'2025-01-11T00:00:00Z')",[id,randomUUID(),hash]);
    return id;
  }
  const doubled=await purchase(a,true,true),omitted=await purchase(a,true,true),pending=await purchase(a,false,false),foreign=await purchase(b,true,true);
  const external=randomUUID();
  const er=(id:string,kind:string,entries:string[],revision=1)=>({requestId:id,kind,entries,revision,coverage:'complete',sourceRef:'archive/january',
    observedAt:'2025-01-31T00:00:00Z'});
  const imported=er(doubled,'delivery-receipt',['d1']);
  await check(vendor+'/terms',a.ops,terms,403);await check(vendor+'/terms',a.finance,terms,201);
  await check(vendor+'/terms',a.finance,terms,200);await check(vendor+'/terms',a.finance,{...terms,unitPrice:'10'},409);
  await check(vendor+'/service-evidence',a.ops,imported,201);await check(vendor+'/service-evidence',a.ops,imported,200);
  await check(vendor+'/service-evidence',a.ops,{...imported,entries:['new']},409);
  await check(vendor+'/service-evidence',a.ops,er(foreign,'execution-log',['a']),404);
  const bill={reference:'jan-vendor',version:terms.version,start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',lines:
    Array.from({length:100},(_,i)=>({lineId:'L'+i,requestId:i<2?doubled:i===2?pending:external,units:1,amount:'1000'}))};
  const pair=await Promise.all([call(vendor+'/statements',a.ops,bill),call(vendor+'/statements',a.ops,{...bill,lines:bill.lines.slice().reverse()})]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair[0]!.body.slice(0,300));
  const {id,review}=pair[0]!.json();assert.equal(id,pair[1]!.json().id);
  const url=base+'/statements/'+id,items=review.report.items as ReturnType<typeof reconcileUsage>['items'];
  assert.equal(items.length,4);assert.deepEqual(review.report.totals,{billed:'100000',grossPosted:'2000',refundsPosted:'0',netPosted:'2000',
    knownContractualAmount:'1000',unknownExpected:3,purchases:3,supplierLines:100,exceptions:4});
  assert.equal(items.find(x=>x.requestId===doubled)?.status,'overbilled');
  assert.equal(items.find(x=>x.requestId===omitted)?.status,'buyer-only');
  assert.equal(items.find(x=>x.requestId===pending)?.status,'insufficient-evidence');
  assert.equal(items.find(x=>x.requestId===external)?.status,'supplier-only');
  assert.ok(!JSON.stringify(review).includes(foreign));
  await check(vendor+'/statements',a.ops,{...bill,lines:[]},409);
  await check(vendor+'/statements',a.ops,{...bill,reference:'other'},409);
  await check(vendor+'/statements',a.ops,{...bill,reference:'other',lines:[bill.lines[0],bill.lines[0]]},422);
  assert.deepEqual((await check(base+'/statements',b.ops,undefined,200)).items,[]);
  await check(url,b.ops,undefined,404);await check(url+'/reviews',b.ops,{},404);
  const line=url+'/reviews/'+review.id+'/items/'+doubled;
  const inv=await check(line+'/investigations',a.ops,{attempt:'one',planner:'rules'},201);
  assert.equal(inv.run.result.recommendation.outcome,'review-charge');assert.equal(inv.run.result.recommendation.citations.length,4);
  assert.equal((await check(line+'/investigations',a.ops,{attempt:'one',planner:'rules'},200)).run.id,inv.run.id);
  await check(line+'/investigations',b.ops,undefined,404);
  await check(line+'/decisions',a.ops,{action:'accept',reason:'Reviewed.'},403);
  await check(line+'/decisions',a.ops,{action:'inquire',reason:'Clarify second delivery.'},201);
  await check(line+'/decisions',a.ops,{action:'inquire',reason:'Clarify second delivery.'},200);
  const escalation=await check(line+'/decisions',a.ops,{action:'escalate',reason:'One verified delivery and two invoice lines.'},201);
  const caseUrl=base+'/cases/'+escalation.caseId;
  assert.equal((await check(base+'/cases',a.finance,undefined,200)).items.length,1);
  await check(caseUrl,b.finance,undefined,404);
  const incident=await check(caseUrl,a.finance,undefined,200);
  assert.equal(incident.purchaseTrail.requestId,doubled);
  assert.equal(incident.events[0].operatorId,'payer-a-ops');
  await check(caseUrl+'/transitions',a.finance,{action:'resolve',expectedVersion:1,note:'Checked.',reviewId:review.id},409);
  await check(caseUrl+'/transitions',a.ops,{action:'follow-up',expectedVersion:1,note:'Vendor was asked for the original receipt.',reviewId:review.id},200);
  await check(line+'/decisions',b.finance,{action:'accept',reason:'Reviewed.'},404);
  await check(vendor+'/service-evidence',a.ops,er(doubled,'delivery-receipt',['d1','d2'],2),201);
  await check(line+'/decisions',a.finance,{action:'accept',reason:'Reviewed.'},409);
  const latest=await check(url+'/reviews',a.ops,{},200);assert.notEqual(latest.id,review.id);
  assert.equal(latest.report.items.find((x:{requestId:string})=>x.requestId===doubled).status,'matched');
  assert.equal((await check(url+'?reviewId='+review.id,a.ops,undefined,200)).decisions.length,2);
  await check(url+'/reviews/'+latest.id+'/items/'+doubled+'/decisions',a.finance,{action:'accept',reason:'Two distinct delivery receipts verified.'},201);
  const routing='/finance/operations/triage/supplier/'+escalation.caseId+'/routing';
  const assign={expectedVersion:2,assigneeId:'payer-a-fin',priority:'high',dueAt:'2025-02-08T00:00:00Z',note:'Verify the second delivery receipt.'};
  await check(routing,b.finance,assign,404);await check(routing,a.finance,{...assign,assigneeId:'payer-b-fin'},422);
  await check(routing,a.finance,assign,201);await check(routing,a.finance,assign,200);
  const mine=await check('/finance/operations/triage?queue=mine',a.finance,undefined,200);
  assert.equal(mine.items[0].kind,'supplier');assert.equal(mine.items[0].id,escalation.caseId);
  await check(caseUrl+'/transitions',a.finance,{action:'resolve',expectedVersion:3,note:'Accepted updated receipt roster.',reviewId:latest.id},200);
  assert.equal((await check(caseUrl,a.ops,undefined,200)).events.length,4);
  assert.equal((await check(base+'/cases?status=resolved',a.ops,undefined,200)).items.length,1);
  await assert.rejects(pool.query('UPDATE supplier_statements SET reference=$1 WHERE id=$2',['rewrite',id]),{code:'23514'});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,3);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_refund_requests')).rows[0].n,0);
  const period='?from=2025-01-01&until=2025-02-01';
  const spend=await check(base+'/spending'+period,a.ops,undefined,200);
  assert.equal(spend.totals.orders,3);assert.equal(spend.totals.netPosted,'2000');assert.equal(spend.totals.verifiedDeliveries,2);
  assert.equal(spend.totals.unresolvedBillGroups,3);
  assert.equal((await check(base+'/spending'+period,b.ops,undefined,200)).totals.netPosted,'1000');
  const partial=await check(base+'/spending?from=2025-01-11&until=2025-01-12',a.ops,undefined,200);
  assert.equal(partial.bills[0].windowCoverage,'overlap');assert.equal(partial.totals.unresolvedBillGroups,3);
  const activity=await check(base+'/spending/activity'+period,a.ops,undefined,200);assert.equal(activity.items.length,2);
  assert.deepEqual(activity.items.map((r:{requestId:string})=>r.requestId).sort(),[doubled,omitted].sort());
  assert.equal(activity.items[0].delivery,'verified');assert.equal(activity.items[0].amountUnits,'1000');
  assert.equal((await check(base+'/spending/activity'+period+'&agentId='+b.agentId,a.ops,undefined,200)).items.length,0);
  const preview=await check(vendor+'/policy-preview',a.ops,{from:'2025-01-01',until:'2025-02-01',dailyCap:'2000'},200);
  assert.equal(preview.attempted,3);assert.equal(preview.blocked,1);assert.equal(preview.blockedAmount,'1000');
  assert.ok(preview.rows.every((r:{requestId:string})=>r.requestId!==foreign));
  await check(vendor+'/policy-preview',a.ops,{from:'2025-02-30',until:'2025-03-02',dailyCap:'0'},422);
  // A restored source state can match an older content digest and still be the newest observation.
  await pool.query('UPDATE gateway_demo_purchases SET commitment_satisfied=false WHERE request_id=$1',[omitted]);
  const changed=await check(url+'/reviews',a.ops,{},200);
  await pool.query('UPDATE gateway_demo_purchases SET commitment_satisfied=true WHERE request_id=$1',[omitted]);
  const restored=await check(url+'/reviews',a.ops,{},200);
  assert.notEqual(changed.id,latest.id);assert.equal(restored.id,latest.id);
  const observed=await check(url,a.ops,undefined,200);assert.equal(observed.review.id,restored.id);
  assert.deepEqual(observed.captures.slice(0,3).map((x:{reviewId:string})=>x.reviewId),[latest.id,changed.id,latest.id]);
  const refundHash='0x'+'4'.repeat(64);
  await pool.query(`INSERT INTO gateway_payment_refunds(request_id,network,transaction_hash,log_index,block_number,block_hash,reason,posted_at)
    VALUES($1,'eip155:5042002',$2,0,123,$2,'Synthetic full refund','2025-02-05 00:00Z')`,[doubled,refundHash]);
  const feb=await check(base+'/spending?from=2025-02-01&until=2025-03-01',a.ops,undefined,200);
  assert.deepEqual([feb.totals.orders,feb.totals.posted,feb.totals.refunded,feb.totals.netPosted],[0,'0','1000','-1000']);
  const febCash=await check(base+'/spending/activity?from=2025-02-01&until=2025-03-01',a.ops,undefined,200);
  assert.deepEqual([febCash.items[0].kind,febCash.items[0].amountUnits,febCash.items[0].paymentReference],['refund','-1000',refundHash]);
  const postRefund=await check(url+'/reviews',a.ops,{},200);
  assert.deepEqual([postRefund.report.totals.grossPosted,postRefund.report.totals.refundsPosted,postRefund.report.totals.netPosted],['2000','1000','1000']);
});
