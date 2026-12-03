import {readFile,stat} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {bindAttachment} from './billing-attachments.js';
import {agreementPointer,bindAgreement} from './billing-agreement-source.js';
import {attachmentPolicyVersion,investigateConditionalFee} from './conditional-fee-investigation.js';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {investigateFee,ruleFeeInvestigator} from './supplier-fee-investigation.js';
import {investigateMeteredFee,meterSourceDigest} from './metered-fees.js';
import {reconcileUsage} from './supplier-billing.js';
import {receiptDigest,type HandoffContent} from './supplier-review-handoffs.js';

const same=(a:unknown,b:unknown)=>a!==undefined&&b!==undefined&&evidenceDigest(a)===evidenceDigest(b);
function check(condition:unknown,code:string):asserts condition {if(!condition)throw new Error(code);}
export async function verifySupplierHandoff(packet:unknown,expectedReceipt?:string) {
  const p=packet as {receipt:Record<string,unknown>;content:HandoffContent;receiptSha256:string};
  check(p?.content?.format==='agenttreasury.supplier-review.v1'&&p.receipt,'INVALID_HANDOFF_FORMAT');
  const r=p.receipt,c=p.content,i=c.item;
  check(receiptDigest(r)===p.receiptSha256,'RECEIPT_DIGEST_MISMATCH');
  if(expectedReceipt!==undefined)check(/^[a-f0-9]{64}$/i.test(expectedReceipt)&&p.receiptSha256===expectedReceipt.toLowerCase(),'TRUSTED_RECEIPT_MISMATCH');
  check(evidenceDigest(c)===r.evidenceSha256,'EVIDENCE_DIGEST_MISMATCH');
  check(c.requestId===i?.requestId&&c.requestId===r.requestId&&c.review.id===r.reviewId&&c.statement.id===r.statementId&&
    (c.advisory?.id??null)===r.advisoryId&&c.statement.version===c.terms.version&&
    (!i.purchase||i.purchase.requestId===c.requestId)&&i.invoice.every(l=>l.requestId===c.requestId),'LINKED_SUBJECT_MISMATCH');
  check(new Set(i.invoice.map(l=>l.lineId)).size===i.invoice.length,'DUPLICATE_INCLUDED_LINE');
  if(c.agreement){
    const doc=c.agreement;
    const bound=bindAgreement(c.terms.clause,c.terms.qualifications??[],{reference:doc.reference,text:doc.text,sha256:doc.sha256,baseStart:doc.base.from,
      qualificationStarts:doc.qualifications.map(q=>({id:q.id,start:q.from}))});
    check(same(doc,bound)&&same(c.terms.origin,agreementPointer(bound)),'AGREEMENT_POINTER_MISMATCH');
  }else check(!c.terms.origin,'MISSING_AGREEMENT_CONTENT');
  for(const clause of c.terms.qualifications??[]){
    if(clause.requiredAttachment)check(c.agreement&&clause.requiredAttachment.trim().length>0&&clause.text.includes(clause.requiredAttachment),
      'UNVERIFIED_ATTACHMENT_REFERENCE');
  }
  for(const [id,attachment] of Object.entries(c.terms.attachments??{})){
    const declared=c.terms.qualifications?.find(q=>q.id===id);
    check(c.agreement&&declared&&attachment.approvedBy&&Number.isFinite(Date.parse(attachment.approvedAt)),'INVALID_ATTACHMENT_APPROVAL');
    const source=attachment.document;
    const verified=bindAttachment(declared,{reference:attachment.reference,quote:attachment.quote,text:source.text,sha256:source.sha256,
      quoteStart:source.base.from});
    check(same(source,verified),'ATTACHMENT_SOURCE_MISMATCH');
  }
  const history=c.statement.history;
  if(history){
    check(Number.isSafeInteger(history.revision)&&history.revision>=2&&Array.isArray(history.ancestors)&&history.ancestors.length===history.revision-1
      &&typeof history.reason==='string'&&history.reason.trim().length>0&&history.ancestors.at(-1)?.id===history.supersedesId
      &&new Set(history.ancestors.map(a=>a.id)).size===history.ancestors.length
      &&history.ancestors.every((a,n)=>a.revision===n+1&&a.id!==c.statement.id&&/^[1-9][0-9]*$/.test(a.id)&&/^[0-9a-f]{64}$/.test(a.contentHash)),
      'INVALID_STATEMENT_HISTORY');
  }
  let verifiedSourceRecords=0;
  for(const e of i.purchase?.evidence??[]){
    const digest=evidenceDigest({requestId:c.requestId,kind:e.kind,revision:e.revision,coverage:e.coverage,sourceRef:e.sourceRef,
      observedAt:new Date(e.observedAt).toISOString(),entries:e.entries,organizationId:c.organizationId,merchant:c.statement.merchantId});
    check(digest===e.sourceDigest,'SERVICE_EXPORT_DIGEST_MISMATCH');verifiedSourceRecords++;
  }
  for(const m of i.purchase?.meters??[]){
    check(m.requestId===c.requestId&&meterSourceDigest(c.organizationId,c.statement.merchantId,m)===m.sourceDigest,'QUANTITY_METER_DIGEST_MISMATCH');
    verifiedSourceRecords++;
  }
  for(const e of i.purchase?.partyReplies??[]){
    if(e.sourceStatementId)check(['plan-configuration','provider-price','dedup-retention'].includes(e.kind)&&
      history?.ancestors.some(a=>a.id===e.sourceStatementId)&&'requestId' in e.document&&e.document.requestId===c.requestId,'INVALID_INHERITED_SOURCE');
    const digest=evidenceDigest({statement:e.sourceStatementId??c.statement.id,requestId:c.requestId,kind:e.kind,party:e.party,revision:e.revision,coverage:e.coverage,sourceRef:e.sourceRef,
      observedAt:new Date(e.observedAt).toISOString(),document:e.document});
    check(digest===e.sourceDigest,'PARTY_REPLY_DIGEST_MISMATCH');verifiedSourceRecords++;
  }
  const recomputed=reconcileUsage(c.terms,i.invoice,i.purchase?[i.purchase]:[]).items[0];
  check(recomputed,'MISSING_RECONCILIATION');
  for(const field of ['status','expected','verifiedMinimum','billed','units','netPosted','billedMinusGrossPosted'] as const){
    check(same(i[field],recomputed[field]),'RECONCILIATION_MISMATCH');
  }
  if(i.measurement||recomputed.measurement)check(same(i.measurement,recomputed.measurement),'QUANTITY_EVIDENCE_MISMATCH');
  let groundedObservations=0,adviceStatus='no-advice-included';
  if(c.advisory){
    const t=c.advisory.result as {version?:string;stop?:string;observations?:{ref:string;digest:string;data:unknown}[];recommendation?:{clauseId?:string;question?:string;competingSources?:{proposed?:string}};amountDecision?:string};
    check(c.advisory.status!=='running'&&!!t,'ADVISORY_NOT_TERMINAL');
    adviceStatus=t.stop??'no-recorded-stop';
    const observations=t.observations??[],prefix='review:'+c.review.id+'/request:'+c.requestId+'/';
    const seen=new Set<string>();
    for(const observation of observations){
      check(observation.ref.startsWith(prefix)&&!seen.has(observation.ref)&&evidenceDigest(observation.data)===observation.digest,'OBSERVATION_MISMATCH');
      seen.add(observation.ref);groundedObservations++;
    }
    if(t.recommendation){
      check(t.stop==='finished','INCOMPLETE_RECOMMENDATION');
      const signal=AbortSignal.timeout(5000);
      const replay=c.terms.basis==='metered-usage'?investigateMeteredFee(c.review.id,c.terms,i):c.terms.qualifications?.length&&i.purchase?
        await investigateConditionalFee(c.review.id,c.terms,i,async()=>({selection:{clauseId:t.recommendation?.clauseId,question:t.recommendation?.competingSources?.proposed??t.recommendation?.question}}),signal,t.version===attachmentPolicyVersion):
        await investigateFee(c.review.id,c.terms,i,ruleFeeInvestigator,signal);
      check(same(replay.recommendation,t.recommendation)&&same(replay.observations,observations),'CITED_DECISION_REPLAY_MISMATCH');
      if('amountDecision' in replay)check(replay.amountDecision===t.amountDecision,'WITHHOLDING_MISMATCH');
    }else check(t.stop!=='finished','MISSING_FINAL_RECOMMENDATION');
  }
  return {verified:true,receiptSha256:p.receiptSha256,externallyPinned:expectedReceipt!==undefined,statement:c.statement.reference,requestId:c.requestId,
    originalAgreement:c.agreement!==null,verifiedSourceRecords,groundedObservations,adviceStatus,
    scope:'One request from a captured review. Whole-statement and whole-review digests are parent references. Source identity, service quality and contractual entitlement require separate evidence.'};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    const {values}=parseArgs({options:{input:{type:'string'},'expected-receipt':{type:'string'}}});
    if(!values.input)throw new Error('Use --input PACKET.json [--expected-receipt SHA256].');
    if((await stat(values.input)).size>8*1024*1024)throw new Error('HANDOFF_FILE_TOO_LARGE');
    const result=await verifySupplierHandoff(JSON.parse(await readFile(values.input,'utf8')),values['expected-receipt']);
    console.log(JSON.stringify(result,null,2));
  }catch(err){console.error(err instanceof Error&&/^[A-Z_]+$/.test(err.message)?err.message:'Invalid handoff input or command.');process.exitCode=1;}
}
