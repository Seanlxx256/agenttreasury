import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {meterAgreement,priceMeteredUsage,type MeterRecord,type MeterRule} from '../src/metered-fees.js';
import {seedGateway} from '../src/seed.js';
import {verifySupplierHandoff} from '../src/verify-supplier-handoff.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {operatorTestDatabase} from './operator-test-database.js';

const rate:MeterRule={unit:'source-code-point',perQuantity:'1000',rounding:'nearest-half-up-per-request'};
test('per-request integer pricing rounds exact fractions at the contracted boundary, including above safe JS integer range',()=>{
  assert.equal(priceMeteredUsage('500','1',rate),'1');assert.equal(priceMeteredUsage('499','1',rate),'0');
  assert.equal(priceMeteredUsage('500','1',{...rate,rounding:'down-per-request'}),'0');
  assert.equal(priceMeteredUsage('1','1',{...rate,rounding:'up-per-request'}),'1');
  assert.equal(priceMeteredUsage('0','9999',{...rate,rounding:'up-per-request'}),'0');
  assert.equal(priceMeteredUsage('90071992547409930000','1000',rate),'90071992547409930000');
  const row:MeterRecord={id:'1',requestId:'x',party:'buyer',unit:rate.unit,revision:1,sourceRef:'buyer',observedAt:'2025-01-10T00:00:00Z',
    coverage:'complete',entries:[],sourceDigest:'d',recordedBy:null,recordedAt:'2025-01-11T00:00:00Z'};
  const b={...row,party:'merchant' as const,sourceRef:'merchant'};
  assert.equal(meterAgreement(rate,[row,b]).agreedQuantity,'0');assert.equal(meterAgreement(rate,[row]).agreedQuantity,null);
  assert.equal(meterAgreement(rate,[row,{...b,sourceRef:'buyer'}]).status,'same-source');
  assert.equal(meterAgreement(rate,[row,{...b,unit:'compute-ms'}]).status,'unit-mismatch');
  assert.equal(meterAgreement(rate,[row,{...b,coverage:'partial'}]).agreedQuantity,null);
  assert.equal(meterAgreement(rate,[{...row,entries:[{key:'a',quantity:'500'}]},{...b,entries:[{key:'b',quantity:'500'}]}]).status,'quantity-conflict');
});

test('quantity billing binds separate party exports, freezes a disputed amount and replays the corrected charge and receipt',async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const identity={origin:'https://quantity.invalid',payer:'0x'+'1'.repeat(40),recipient:'0x'+'2'.repeat(40)};
  for(const org of ['meter-north','meter-south'])await manageWorkItemOperator(pool,['create-org',org]);
  const token=await manageWorkItemOperator(pool,['create','north-review','finance','read,accept,open,collect-evidence,follow-up','meter-north']);
  const other=await manageWorkItemOperator(pool,['create','south-review','finance','read,open,collect-evidence','meter-south']);
  const data=await seedGateway(pool,{...identity,organizationId:'meter-north'});await seedGateway(pool,{...identity,organizationId:'meter-south'});
  const id=randomUUID(),base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+data.merchantId;
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,payer,recipient,nonce,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://quantity.invalid/usage',$2,$3,$4,10,$5,$6,'2025-01-09','reserved','2025-01-09T00:00:00Z')`,[id,identity.payer,identity.recipient,'0x'+'c'.repeat(64),data.merchantId,data.taskId]);
  async function call(path:string,body:object|undefined,status:number,actor=token){
    const r=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+actor},payload:body});
    assert.equal(r.statusCode,status,r.body.slice(0,450));return r.json();
  }
  const terms={version:'characters-1',basis:'metered-usage',meter:rate,unitPrice:'7',effectiveFrom:'2025-01-01T00:00:00Z',clause:'Seven atomic USDC per thousand source code points. Round half up once per request.'};
  await call(vendor+'/terms',{...terms,qualifications:[{id:'untranslated',text:'Further exclusions.'}]},422);
  await call(vendor+'/terms',{...terms,meter:undefined},422);
  await call(vendor+'/terms',terms,201);await call(vendor+'/terms',terms,200);
  const invoice={reference:'jan-input',version:terms.version,start:terms.effectiveFrom,end:'2025-02-01T00:00:00Z',
    lines:[{lineId:'s1',requestId:id,units:450,amount:'3'},{lineId:'s2',requestId:id,units:600,amount:'5'}]};
  const first=await call(vendor+'/statements',invoice,201),path=base+'/statements/'+first.id;
  assert.equal(first.review.report.items[0].expected,null);
  const buyer={...{requestId:id,party:'buyer',revision:1,coverage:'complete',sourceRef:'buyer/usage',observedAt:'2025-01-12T00:00:00Z'},
    unit:rate.unit,entries:[{key:'s2',quantity:'600'},{key:'s1',quantity:'450'}]};
  await call(vendor+'/quantity-readings',buyer,404,other);
  await call(vendor+'/quantity-readings',{...buyer,entries:[buyer.entries[0],buyer.entries[0]]},422);
  await call(vendor+'/quantity-readings',buyer,201);await call(vendor+'/quantity-readings',{...buyer,entries:buyer.entries.slice().reverse()},200);
  await call(vendor+'/quantity-readings',{...buyer,coverage:'partial'},409);
  const seller={...buyer,party:'merchant',sourceRef:'supplier/usage',entries:[{key:'s1',quantity:'451'},{key:'s2',quantity:'599'}]};
  await call(vendor+'/quantity-readings',seller,201);
  const conflict=await call(path+'/reviews',{},200);
  assert.deepEqual(conflict.report.items[0].measurement.differences,['s1','s2']);assert.equal(conflict.report.items[0].expected,null);
  await call(vendor+'/quantity-readings',{...seller,revision:2,entries:buyer.entries},201);
  const agreed=await call(path+'/reviews',{},200),line=agreed.report.items[0];
  assert.deepEqual([line.measurement.agreedQuantity,line.expected,line.billed,line.status],['1050','7','8','overbilled']);
  const target=path+'/reviews/'+agreed.id+'/items/'+id;
  const investigation=await call(target+'/investigations',{planner:'model',attempt:'review-input'},201);
  assert.equal(investigation.run.result.modelInvoked,false);assert.equal(investigation.run.result.recommendation.outcome,'review-charge');
  const issued=await call(target+'/handoffs',{attempt:'share',advisoryId:investigation.run.id},201);
  const packet=await call(base+'/handoffs/'+issued.receipt.id,undefined,200);
  const verified=await verifySupplierHandoff(packet,issued.receiptSha256);assert.equal(verified.verifiedSourceRecords,2);assert.equal(verified.groundedObservations,5);
  assert.equal((await call(path+'?reviewId='+conflict.id,undefined,200)).review.report.items[0].expected,null);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,0);
});

test('a period with 20,000 current segments is reviewable; one extra segment preserves the last frozen capture',async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  await manageWorkItemOperator(pool,['create-org','meter-volume']);
  const token=await manageWorkItemOperator(pool,['create','volume-review','finance','read,accept,open,collect-evidence','meter-volume']);
  const payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  const data=await seedGateway(pool,{origin:'https://volume.invalid',payer,recipient,organizationId:'meter-volume'});
  const base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+data.merchantId;
  async function call(path:string,body:object|undefined,status:number){
    const response=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
    assert.equal(response.statusCode,status,response.body.slice(0,300));return response.json();
  }
  const day='2025-01-01T00:00:00Z';
  await call(vendor+'/terms',{version:'volume',basis:'metered-usage',meter:rate,unitPrice:'1',effectiveFrom:day,clause:'Unit capacity fixture.'},201);
  const all=[];
  const entries=Array.from({length:1000},(_,i)=>({key:'segment-'+i,quantity:'1'}));
  for(let i=0;i<11;i++){
    const requestId=randomUUID();all.push(requestId);
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,payer,recipient,nonce,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
      VALUES($1,'https://volume.invalid/usage',$2,$3,$4,1,$5,$6,'2025-01-10','reserved','2025-01-10T00:00:00Z')`,
      [requestId,payer,recipient,'0x'+(i+1).toString(16).padStart(64,'0'),data.merchantId,data.taskId]);
    if(i<10)for(const party of ['buyer','merchant'])await call(vendor+'/quantity-readings',{requestId,party,revision:1,unit:rate.unit,
      coverage:'complete',sourceRef:party+'/vol',observedAt:'2025-01-11T00:00:00Z',entries},201);
  }
  const initial=await call(vendor+'/statements',{reference:'volume',version:'volume',start:day,end:'2025-02-01T00:00:00Z',
    lines:all.map((requestId,i)=>({requestId,lineId:'line-'+i,units:1000,amount:'1'}))},201);
  assert.equal(initial.review.report.totals.unknownExpected,1);
  const path=base+'/statements/'+initial.id;
  const reading={requestId:all[10],party:'buyer',revision:1,unit:rate.unit,coverage:'complete',sourceRef:'buyer/extra',observedAt:'2025-01-11T01:00:00Z',entries:entries.slice(0,1)};
  await call(vendor+'/quantity-readings',reading,201);
  assert.equal((await call(path+'/reviews',{},422)).code,'BILLING_METER_PERIOD_TOO_LARGE');
  assert.equal((await call(path,undefined,200)).review.id,initial.review.id);
  // Historical meter payloads must not consume the current materialization budget.
  await call(vendor+'/quantity-readings',{...reading,revision:2,entries:[]},201);
  assert.equal((await call(path+'/reviews',{},200)).report.items.length,11);
});
