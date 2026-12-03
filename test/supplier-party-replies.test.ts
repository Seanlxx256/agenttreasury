import assert from 'node:assert/strict';
import {bindAgreement} from '../src/billing-agreement-source.js';
import {verifySupplierHandoff} from '../src/verify-supplier-handoff.js';
import {receiptDigest} from '../src/supplier-review-handoffs.js';
import {evidenceDigest} from '../src/gateway-balance-evidence.js';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {fetchRestrictedHandoff,verifyReaderRole} from '../src/restricted-handoff-reader.js';
import {buildApp} from '../src/app.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {seedGateway} from '../src/seed.js';
import {comparePartyReplies,normalizePartyDocument,type PartyReply,type CreditMemo} from '../src/supplier-party-replies.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('UTF-8 spans and raw checksum bind repeated agreement text and Unicode quotes without normalizing the original',()=>{
  const main='Pay per job.',qual='Accepted by buyer.',text='€ 😀\\r\\n'+main+'\\r\\n'+qual+' | '+qual;
  const start=Buffer.from(text).lastIndexOf(Buffer.from(qual));
  assert.throws(()=>bindAgreement(main,[{id:'q',text:qual}],{reference:'v',text}),/AMBIGUOUS_AGREEMENT_QUOTE/);
  const src={reference:'v',text,qualificationStarts:[{id:'q',start}]};
  const doc=bindAgreement(main,[{id:'q',text:qual}],src);
  assert.equal(Buffer.from(doc.text).subarray(doc.qualifications[0]!.from,doc.qualifications[0]!.to).toString(),qual);
  assert.equal(doc.qualifications[0]!.from,start);assert.ok(doc.bytes>doc.text.length);
  assert.throws(()=>bindAgreement(main,[{id:'q',text:qual}],{...src,sha256:'0'.repeat(64)}),/DIGEST_MISMATCH/);
  assert.throws(()=>bindAgreement(main,[{id:'q',text:qual}],{...src,qualificationStarts:[{id:'q',start:start-1}]}),/QUOTE_MISMATCH/);
});

test('memo corroboration keeps incompatible lines, copied evidence, disputed facts and issued credits distinct',()=>{
  const memo:CreditMemo={memoRef:'CM-001',asset:'USDC',lineIds:['L1'],amountUnits:'1000',state:'issued'};
  const base:PartyReply={id:'1',kind:'credit-memo',party:'buyer',revision:1,coverage:'complete',sourceRef:'buyer-copy',sourceDigest:'a',observedAt:'2025-01-20T00:00:00Z',
    recordedBy:null,recordedAt:'2025-01-20T00:00:00Z',document:memo};
  const merchant:PartyReply={...base,id:'2',party:'merchant',sourceRef:'merchant-copy'};
  const compare=(...rows:PartyReply[])=>comparePartyReplies('credit-memo',rows,['L1']);
  assert.equal(compare(),null);assert.equal(compare(base)?.action,'request-merchant-copy');assert.equal(compare(merchant)?.action,'request-buyer-copy');
  assert.equal(compare(base,{...merchant,sourceRef:'buyer-copy'})?.action,'request-independent-source');
  assert.equal(compare(base,{...merchant,document:{...memo,lineIds:['OTHER']}})?.action,'correct-line-link');
  const conflicting=compare(base,{...merchant,document:{...memo,state:'requested'}});assert.deepEqual(conflicting?.differingFields,['state']);
  assert.equal(conflicting?.action,'review-conflicting-sources');
  assert.equal(compare(base,{...merchant,coverage:'partial'})?.action,'request-merchant-copy');
  assert.equal(compare(base,merchant)?.creditState,'issued');assert.equal(compare(base,merchant)?.action,'review-supported-records');
  assert.throws(()=>normalizePartyDocument('credit-memo',{...memo,lineIds:['L1','L1']},base.observedAt),/INVALID_MEMO_LINE/);
});

test('an original inquiry changes after buyer and merchant replies; stale approval, foreign writes and duplicate charges stay blocked',async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const actor=async(org:string)=>{
    await manageWorkItemOperator(pool,['create-org',org]);
    return (await manageWorkItemOperator(pool,['create',org+'-lead','finance','read,open,collect-evidence,accept,escalate,follow-up',org]))!;
  };
  const north=await actor('reply-north'),south=await actor('reply-south'),payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  const seed=await seedGateway(pool,{origin:'https://reply.invalid',payer,recipient,organizationId:'reply-north'});
  await seedGateway(pool,{origin:'https://reply.invalid',payer,recipient,organizationId:'reply-south'});
  const id=randomUUID();
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://reply.invalid/trace',$2,$3,$4,1000,$5,$6,'2025-01-10','reserved','2025-01-10T10:00:00Z')`,[id,'0x'+'c'.repeat(64),payer,recipient,seed.merchantId,seed.taskId]);
  const base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+seed.merchantId;
  const api=async(path:string,token:string,body:object|undefined,status:number)=>{
    const r=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
    assert.equal(r.statusCode,status,r.body.slice(0,640));return r.json();
  };
  const terms={version:'retry',unitPrice:'1000',basis:'execution',effectiveFrom:'2025-01-01T00:00:00Z',clause:'Unit pricing subject to retries.',
    qualifications:[{id:'timeout',text:'No fees for replay inside a ten-minute grace period after timeout.'}],
    source:{reference:'agreement/001',text:'Agreement 🔎\\nUnit pricing subject to retries.\\nNo fees for replay inside a ten-minute grace period after timeout.'}};
  const accepted=await api(vendor+'/terms',north,terms,201);await api(vendor+'/terms',north,terms,200);
  await api(vendor+'/terms',north,{...terms,source:{...terms.source,text:terms.source.text+' Added.'}},409);
  const source=await api(vendor+'/terms/retry/source',north,undefined,200);assert.equal(source.document.sha256,accepted.terms.origin.sha256);
  assert.equal(source.document.text,terms.source.text);await api(vendor+'/terms/retry/source',south,undefined,404);
  const s=await api(vendor+'/statements',north,{reference:'jan-retries',version:'retry',start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',
    lines:[{lineId:'retry1',requestId:id,units:1,amount:'1000',note:'Fee for the replay.'}]},201);
  const statement=base+'/statements/'+s.id,path=statement+'/items/'+id+'/party-replies',line=(v:string)=>statement+'/reviews/'+v+'/items/'+id;
  const inquiry=async(v:string)=>(await api(line(v)+'/investigations',north,{attempt:'same-review',planner:'rules'},201)).run.result;
  const firstInquiry=await inquiry(s.review.id);assert.equal(firstInquiry.recommendation.outcome,'request-evidence');
  assert.equal(firstInquiry.observations[0].data.origin.sha256,source.document.sha256);
  assert.equal(firstInquiry.observations[0].data.origin.text,undefined);
  const original={originalRef:'attempt-1',repeatRef:'attempt-2',originalAt:'2025-01-10T10:00:01Z',repeatAt:'2025-01-10T10:01:01Z',trigger:'timeout'};
  const buyer={party:'buyer',revision:1,coverage:'complete',sourceRef:'buyer-log',observedAt:'2025-01-11T00:00:00Z',document:original};
  await api(path+'/retry-timeline',south,buyer,404);
  const inserted=await api(path+'/retry-timeline',north,buyer,201);
  assert.equal((await api(path+'/retry-timeline',north,buyer,200)).reply.id,inserted.reply.id);
  await api(path+'/retry-timeline',north,{...buyer,sourceRef:'different'},409);
  await api(line(s.review.id)+'/decisions',north,{action:'accept',reason:'Outdated.'},409);
  const rev=async()=>(await api(statement+'/reviews',north,{},200)).id;
  assert.equal((await inquiry(await rev())).recommendation.outcome,'request-merchant-copy');
  const seller={...buyer,party:'merchant',sourceRef:'merchant-log',document:{...original,repeatAt:'2025-01-10T10:23:01Z'}};
  await api(path+'/retry-timeline',north,seller,201);
  const conflict=await inquiry(await rev());assert.equal(conflict.recommendation.outcome,'review-conflicting-sources');assert.match(conflict.recommendation.draft,/repeatAt/);
  await api(path+'/retry-timeline',north,{...seller,revision:2,document:original},201);
  const agreedReview=await rev();
  const aligned=await inquiry(agreedReview);assert.equal(aligned.recommendation.outcome,'review-supported-records');
  assert.equal(aligned.observations.at(-1).data.elapsedMs,60000);assert.equal(aligned.amountDecision,'withheld');
  assert.ok(aligned.recommendation.citations.every((ref:string)=>aligned.observations.some((o:{ref:string})=>o.ref===ref)));
  assert.equal((await api(path,north,undefined,200)).items.length,3);await api(path,south,undefined,404);
  const parent=line(agreedReview),hand=parent+'/handoffs',run=(await api(parent+'/investigations',north,undefined,200)).items[0];
  const pair=await Promise.all([app.inject({url:hand,method:'POST',headers:{authorization:'Bearer '+north},payload:{attempt:'finance-handoff',advisoryId:run.id}}),
    app.inject({url:hand,method:'POST',headers:{authorization:'Bearer '+north},payload:{attempt:'finance-handoff',advisoryId:run.id}})]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201]);
  const issued=pair[0]!.json(),getPacket=base+'/handoffs/'+issued.receipt.id;
  assert.equal(issued.receipt.id,pair[1]!.json().receipt.id);
  const packet=await api(getPacket,north,undefined,200);
  const proof=await verifySupplierHandoff(packet,issued.receiptSha256);
  assert.equal(proof.verifiedSourceRecords,2);assert.equal(proof.originalAgreement,true);assert.equal(proof.externallyPinned,true);
  assert.ok(proof.groundedObservations>=4);assert.equal(proof.adviceStatus,'finished');
  await api(getPacket,south,undefined,404);await api(hand,south,undefined,404);
  await api(hand,north,{attempt:'finance-handoff'},409);
  await api(line(s.review.id)+'/handoffs',north,{attempt:'wrong-run',advisoryId:run.id},404);
  assert.equal((await api(hand,north,undefined,200)).items.length,1);
  const old=await api(line(s.review.id)+'/handoffs',north,{attempt:'older-snapshot'},201);
  const oldPacket=await api(base+'/handoffs/'+old.receipt.id,north,undefined,200);
  assert.equal((await verifySupplierHandoff(oldPacket,old.receiptSha256)).verifiedSourceRecords,0);
  const {host,port,database}=pool.options,readerPassword=randomUUID();
  await pool.query("CREATE ROLE handoff_trial LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '"+readerPassword+"'");
  const reader=new Pool({host,port,database,user:'handoff_trial',password:readerPassword});
  try {
    await assert.rejects(verifyReaderRole(reader),/RESTRICTED_READER_ROLE_REQUIRED/);
    await pool.query('GRANT EXECUTE ON FUNCTION public.read_issued_supplier_handoff(text,bigint) TO handoff_trial');
    const fetched=await fetchRestrictedHandoff(reader,north,issued.receipt.id,issued.receiptSha256);
    assert.deepEqual(fetched.packet,packet);assert.equal(fetched.role.canWriteBusinessTables,false);
    await assert.rejects(fetchRestrictedHandoff(reader,south,issued.receipt.id,issued.receiptSha256),/HANDOFF_NOT_FOUND/);
    const service=(await manageWorkItemOperator(pool,['create-service','receipt-helper','reply-north','read',new Date(Date.now()+60000).toISOString()]))!;
    assert.deepEqual((await fetchRestrictedHandoff(reader,service,issued.receipt.id,issued.receiptSha256)).packet,packet);
    await manageWorkItemOperator(pool,['revoke','receipt-helper']);
    await assert.rejects(fetchRestrictedHandoff(reader,service,issued.receipt.id,issued.receiptSha256),/READER_UNAUTHORIZED/);
    await assert.rejects(fetchRestrictedHandoff(pool,north,issued.receipt.id,issued.receiptSha256),/RESTRICTED_READER_ROLE_REQUIRED/);
    await pool.query('GRANT SELECT ON public.gateway_payment_journal TO handoff_trial');
    await assert.rejects(verifyReaderRole(reader),/RESTRICTED_READER_ROLE_REQUIRED/);
  } finally {await reader.end();}
  const amended=structuredClone(packet);amended.content.item.invoice[0].amount='999999';
  await assert.rejects(verifySupplierHandoff(amended),/EVIDENCE_DIGEST_MISMATCH/);
  amended.receipt.evidenceSha256=evidenceDigest(amended.content);amended.receiptSha256=receiptDigest(amended.receipt);
  await assert.rejects(verifySupplierHandoff(amended),/RECONCILIATION_MISMATCH/);
  await assert.rejects(verifySupplierHandoff(amended,issued.receiptSha256),/TRUSTED_RECEIPT_MISMATCH/);
  const wrong=structuredClone(packet);wrong.content.advisory.result.recommendation.draft='Unsubstantiated archive claim.';
  wrong.receipt.evidenceSha256=evidenceDigest(wrong.content);wrong.receiptSha256=receiptDigest(wrong.receipt);
  await assert.rejects(verifySupplierHandoff(wrong),/CITED_DECISION_REPLAY_MISMATCH/);
  await assert.rejects(pool.query('UPDATE supplier_review_handoffs SET attempt=$1 WHERE id=$2',['rewrite',issued.receipt.id]),{code:'23514'});
  assert.deepEqual((await pool.query('SELECT (SELECT count(*)::int FROM gateway_payment_journal) AS payments,(SELECT count(*)::int FROM gateway_refund_requests) AS refunds')).rows[0],{payments:0,refunds:0});
  await assert.rejects(pool.query('UPDATE supplier_party_replies SET source_ref=$1 WHERE id=$2',['rewrite',inserted.reply.id]),{code:'23514'});
});
