import {evidenceDigest} from './gateway-balance-evidence.js';
import {PaymentError} from './payments.js';

export type Party='buyer'|'merchant';
export type Timeline={originalRef:string;repeatRef:string;originalAt:string;repeatAt:string;trigger:'timeout'|'manual'|'provider-retry'|'unknown'};
export type CreditMemo={memoRef:string;lineIds:string[];amountUnits:string;asset:'USDC';state:'requested'|'issued'|'voided'};
export type PlanRecord={requestId:string;accountPlan:string;configurationRef:string;effectiveFrom:string;effectiveUntil:string|null};
export type PriceRecord={requestId:string;resourceRef:string;currency:string;price:string|null;state:'estimated'|'final';postedAt:string|null};
export type RetentionRecord={requestId:string;operationKeyRef:string;originalAttempt:string;repeatAttempt:string;originalAt:string;repeatAt:string;stateAtRetry:'retained'|'evicted'|'unknown'};
type PartyDocument=Timeline|CreditMemo|PlanRecord|PriceRecord|RetentionRecord;
export const replyKinds=['retry-timeline','credit-memo','plan-configuration','provider-price','dedup-retention'] as const;
export type ReplyKind=typeof replyKinds[number];
export type PartyReplyInput={party:Party;revision:number;coverage:'partial'|'complete';sourceRef:string;observedAt:string;document:PartyDocument};
export type PartyReply=PartyReplyInput&{id:string;kind:ReplyKind;sourceStatementId?:string;sourceDigest:string;recordedBy:string|null;recordedAt:string};
export type FollowUp='request-buyer-copy'|'request-merchant-copy'|'request-independent-source'|'correct-line-link'|'review-conflicting-sources'|'review-supported-records'|'request-final-source';
export type ReplyComparison={action:FollowUp;reason:string;differingFields:string[];sources:string[];elapsedMs?:number;creditState?:CreditMemo['state'];completeParties:Party[]};

export function normalizePartyDocument(kind:ReplyKind,document:PartyDocument,observedAt:string,
  subject?:{requestId:string;authorizedAt:string|Date}) {
  if ('requestId' in document && (!subject || document.requestId!==subject.requestId)) throw new PaymentError(422,'PARTY_DOCUMENT_REQUEST_MISMATCH');
  const asTime=(value:string)=>new Date(value).toISOString();
  const authorized=subject?new Date(subject.authorizedAt).getTime():0;
  if(kind==='plan-configuration'){
    const plan=document as PlanRecord,from=asTime(plan.effectiveFrom),until=plan.effectiveUntil===null?null:asTime(plan.effectiveUntil);
    if(Date.parse(from)>authorized || (until!==null && Date.parse(until)<=authorized) || Date.parse(observedAt)<authorized)
      throw new PaymentError(422,'PLAN_DOES_NOT_COVER_PURCHASE');
    return {...plan,effectiveFrom:from,effectiveUntil:until};
  }
  if(kind==='provider-price'){
    const price=document as PriceRecord,postedAt=price.postedAt===null?null:asTime(price.postedAt);
    if(Date.parse(observedAt)<authorized || (price.state==='final' && (price.price===null || !postedAt)) || (postedAt && (Date.parse(postedAt)<authorized || Date.parse(postedAt)>Date.parse(observedAt))))
      throw new PaymentError(422,'INVALID_PROVIDER_PRICE_OBSERVATION');
    const value=price.price?.replace(/(\.[0-9]*?)0+$/, '$1').replace(/\.$/,'') ?? null;
    return {...price,postedAt,price:value};
  }
  if(kind==='dedup-retention'){
    const record=document as RetentionRecord,originalAt=asTime(record.originalAt),repeatAt=asTime(record.repeatAt);
    if(record.originalAttempt===record.repeatAttempt || Date.parse(originalAt)<authorized ||
      Date.parse(originalAt)>Date.parse(repeatAt) || Date.parse(repeatAt)>Date.parse(observedAt))
      throw new PaymentError(422,'INVALID_OPERATION_KEY_HISTORY');
    return {...record,originalAt,repeatAt};
  }
  if(kind==='retry-timeline'){
    const t=document as Timeline,originalAt=new Date(t.originalAt).toISOString(),repeatAt=new Date(t.repeatAt).toISOString();
    if(t.originalRef===t.repeatRef||Date.parse(originalAt)>Date.parse(repeatAt)||Date.parse(repeatAt)>Date.parse(observedAt))throw new PaymentError(422,'INVALID_RETRY_TIMELINE');
    return {...t,originalAt,repeatAt};
  }
  const m=document as CreditMemo;
  if(!m.lineIds.length||new Set(m.lineIds).size!==m.lineIds.length)throw new PaymentError(422,'INVALID_MEMO_LINE_REFERENCES');
  return {...m,lineIds:[...m.lineIds].sort()};
}

export function comparePartyReplies(kind:ReplyKind,replies:PartyReply[],invoiceLines:string[]):ReplyComparison|null {
  const records=replies.filter(r=>r.kind===kind);if(!records.length)return null;
  const buyer=records.find(r=>r.party==='buyer'),merchant=records.find(r=>r.party==='merchant');
  const sources=records.map(r=>r.id),completeParties=records.filter(r=>r.coverage==='complete').map(r=>r.party);
  const base={sources,completeParties,differingFields:[] as string[]};
  if(kind==='credit-memo'&&records.some(r=>(r.document as CreditMemo).lineIds.some(id=>!invoiceLines.includes(id)))){
    return {...base,action:'correct-line-link',reason:'A submitted memo points outside these invoice lines. Obtain the document that identifies this purchase.'};
  }
  if(buyer&&merchant){
    const a=buyer.document as unknown as Record<string,unknown>,b=merchant.document as unknown as Record<string,unknown>;
    const differingFields=Object.keys(a).filter(key=>evidenceDigest(a[key])!==evidenceDigest(b[key]));
    if(differingFields.length)return {...base,differingFields,action:'review-conflicting-sources',reason:'The two parties report different facts. Finance needs both original records and an explanation of the differences.'};
    if(buyer.sourceRef===merchant.sourceRef)return {...base,action:'request-independent-source',reason:'Both submissions cite the same underlying source. Request an independently maintained record.'};
  }
  if(!buyer||buyer.coverage!=='complete')return {...base,action:'request-buyer-copy',reason:'Request the buyer’s complete record for the referenced purchase.'};
  if(!merchant||merchant.coverage!=='complete')return {...base,action:'request-merchant-copy',reason:'Request the merchant’s complete record for the referenced purchase.'};
  if(kind==='retry-timeline'){
    const t=buyer.document as Timeline;
    return {...base,action:'review-supported-records',elapsedMs:Date.parse(t.repeatAt)-Date.parse(t.originalAt),
      reason:'The submitted records agree on both attempts. Compare their timestamps and trigger against the quoted clause.'};
  }
  if(kind==='dedup-retention'){
    const r=buyer.document as RetentionRecord;
    return r.stateAtRetry==='unknown'
      ? {...base,action:'request-final-source',reason:'Neither record establishes the operation key state at the retry. Request a contemporaneous retention or eviction record.'}
      : {...base,action:'review-supported-records',reason:'Both submitted records describe the original operation key as '+r.stateAtRetry+' at the retry. Finance can compare that state with the quoted clause.'};
  }
  if(kind==='plan-configuration')return {...base,action:'review-supported-records',reason:'Both submissions identify the same plan and configuration at purchase time. Finance can compare them with the quoted clause.'};
  if(kind==='provider-price'){
    const price=buyer.document as PriceRecord;
    return price.state==='final' && price.price!==null
      ? {...base,action:'review-supported-records',reason:'Both submissions report the final resource price as '+price.price+' '+price.currency+'. Verify its contractual treatment and any currency conversion separately.'}
      : {...base,action:'request-final-source',reason:'The submitted price is provisional. Request the posted resource price, currency and posting time.'};
  }
  const m=buyer.document as CreditMemo;
  return {...base,action:'review-supported-records',creditState:m.state,
    reason:'Both submitted copies describe the memo as '+m.state+'. Finance can check that state against the clause and the separately recorded refund journal.'};
}
