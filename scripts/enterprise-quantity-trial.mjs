import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {Pool} from 'pg';
import {fetchRestrictedHandoff} from '../dist/src/restricted-handoff-reader.js';

// Both source exports are independent fictional fixtures, not a real provider's bill.
export async function exerciseQuantityReview({api,purchase,save,dir,pool,page,base,vendor,north,south}) {
  const terms={version:'march-character-rate',basis:'metered-usage',unitPrice:'7',effectiveFrom:'2025-03-01T00:00:00Z',
    clause:'Bill seven atomic USDC per thousand source code points; round half up once per original request.',
    meter:{unit:'source-code-point',perQuantity:'1000',rounding:'nearest-half-up-per-request'}};
  terms.source={reference:'archive/buyer-merchant-march',text:'March synthetic translation agreement.\n'+terms.clause};
  await api(vendor+'/terms',north.fin,terms,201);
  const requestId=await purchase(north,'2025-03-12T05:20:00Z',true,false);
  const input={reference:'March-translation-usage',version:terms.version,start:terms.effectiveFrom,end:'2025-04-01T00:00:00Z',
    lines:[{requestId,lineId:'part-A',units:450,amount:'3'},{requestId,lineId:'part-B',units:600,amount:'5'}]};
  const statement=await api(vendor+'/statements',north.ops,input,201);
  const path=base+'/statements/'+statement.id;
  const initial=statement.review.report.items[0];
  assert.equal(initial.measurement.status,'missing-both');
  const source={requestId,unit:'source-code-point',coverage:'complete',observedAt:'2025-03-13T10:00:00Z'};
  const buyer={...source,party:'buyer',revision:1,sourceRef:'buyer/translation-input',entries:[{key:'part-A',quantity:'450'},{key:'part-B',quantity:'600'}]};
  const supplier={...source,party:'merchant',revision:1,sourceRef:'merchant/translation-meter',entries:[{key:'part-A',quantity:'451'},{key:'part-B',quantity:'599'}]};
  const correction={...supplier,revision:2,entries:buyer.entries};
  if(page){
    await page.locator('#logout').click();await page.locator('#token').fill(north.fin);await page.locator('#login button').click();
    await page.locator('#supplier-refresh').click();
    await page.locator('#supplier-statements button').filter({hasText:input.reference}).waitFor();
  }
  async function upload(name,document) {
    await save(name,document);
    if(!page)return api(vendor+'/quantity-readings',north.fin,document,201);
    await page.getByText('Import billing documents',{exact:true}).click();
    await page.getByLabel('Merchant ID',{exact:true}).fill(north.merchantId);
    await page.getByLabel('Document type').selectOption('quantity-readings');
    await page.getByLabel('Billing document JSON file').setInputFiles(join(dir,name));
    const completed=page.waitForResponse(r=>r.url().endsWith('/supplier-billing/statements')&&r.request().method()==='GET');
    const imported=page.waitForResponse(r=>r.url().endsWith('/quantity-readings')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Import document',exact:true}).click();
    assert.equal((await imported).status(),201);await completed;
    await page.locator('#supplier-intake details:not([open])').waitFor({state:'attached'});
  }
  await upload('quantity-buyer.json',buyer);await upload('quantity-merchant-1.json',supplier);
  const conflict=await api(path+'/reviews',north.ops,{}),disputed=conflict.report.items[0];
  assert.deepEqual([disputed.measurement.buyerUnits,disputed.measurement.merchantUnits,disputed.expected],['1050','1050',null]);
  assert.deepEqual(disputed.measurement.differences,['part-A','part-B']);
  await save('quantity-conflict.json',conflict);
  await upload('quantity-merchant-2.json',correction);
  const result=await api(path+'/reviews',north.ops,{}),item=result.report.items[0];
  assert.deepEqual([item.status,item.expected,item.billed,item.netPosted],['overbilled','7','8','0']);
  const target=path+'/reviews/'+result.id+'/items/'+requestId;
  const advice=await api(target+'/investigations',north.ops,{planner:'model',attempt:'meter-audit'},201);
  assert.equal(advice.run.result.modelInvoked,false);assert.equal(advice.run.result.recommendation.outcome,'review-charge');
  if(page){
    await page.locator('#supplier-statements button').filter({hasText:input.reference}).click();
    await page.getByText('Buyer and supplier meter comparison',{exact:true}).click();
    await page.locator('#supplier-detail pre:visible').filter({hasText:'1050'}).waitFor();
    await page.locator('#supplier-detail').screenshot({path:join(dir,'reviewed-quantity.png')});
  }
  const issued=await api(target+'/handoffs',north.fin,{attempt:'metered-line',advisoryId:advice.run.id},201);
  const password=randomUUID(),{host,port,database}=pool.options;
  await pool.query("CREATE ROLE meter_archive LOGIN NOSUPERUSER PASSWORD '"+password+"'");
  await pool.query('GRANT EXECUTE ON FUNCTION public.read_issued_supplier_handoff(text,bigint) TO meter_archive');
  const reader=new Pool({host,port,database,user:'meter_archive',password,max:1});
  let role,proof;
  try{
    const retrieved=await fetchRestrictedHandoff(reader,north.fin,issued.receipt.id,issued.receiptSha256);
    ({role,proof}=retrieved);await save('quantity-handoff.json',retrieved.packet);
    await assert.rejects(fetchRestrictedHandoff(reader,south.fin,issued.receipt.id,issued.receiptSha256),/HANDOFF_NOT_FOUND/);
  }finally{await reader.end();}
  const past=await api(path+'?reviewId='+conflict.id,north.ops);
  assert.equal(past.review.report.items[0].expected,null);
  const journal=await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal WHERE request_id=$1',[requestId]);
  assert.equal(journal.rows[0].n,0);
  const report={source:'fictional translation agreement and separate buyer/supplier exports',requestId,terms,receiptSha256:issued.receiptSha256,
    originalAgreement:proof.originalAgreement,role,proof,history:[{review:statement.review.id,status:initial.measurement.status},
    {review:conflict.id,status:disputed.measurement.status,aggregateQuantity:'1050',conflictKeys:disputed.measurement.differences,expected:null},
    {review:result.id,status:item.status,aggregateQuantity:'1050',billed:item.billed,expected:item.expected,atomicUnitsOvercharged:'1'}],
    browserUploads:page?3:0,blockedCrossOrganization:true,paymentPostings:journal.rows[0].n,modelInvoked:false};
  await save('quantity-trial.json',report);
  return {requestId,receiptSha256:issued.receiptSha256,browserUploads:report.browserUploads};
}
