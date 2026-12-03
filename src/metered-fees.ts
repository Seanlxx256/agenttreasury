import {evidenceDigest} from './gateway-balance-evidence.js';
import type {FeeItem,BillingTerms} from './supplier-billing.js';

export const meterUnits=['source-code-point','input-token','compute-ms','egress-byte'] as const;
export type MeterUnit=typeof meterUnits[number];
export type MeterRule={unit:MeterUnit;perQuantity:string;rounding:'up-per-request'|'down-per-request'|'nearest-half-up-per-request'};
export type MeterInput={requestId:string;party:'buyer'|'merchant';unit:MeterUnit;revision:number;sourceRef:string;observedAt:string;
  coverage:'partial'|'complete';entries:{key:string;quantity:string}[]};
export type MeterRecord=MeterInput&{id:string;sourceDigest:string;recordedBy:string|null;recordedAt:string};
export const canonicalMeterEntries=(entries:MeterInput['entries'])=>entries.slice().sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
export function meterSourceDigest(org:string,merchant:string,e:MeterInput){
  return evidenceDigest({org,merchant,requestId:e.requestId,party:e.party,unit:e.unit,revision:e.revision,sourceRef:e.sourceRef,
    observedAt:new Date(e.observedAt).toISOString(),coverage:e.coverage,entries:canonicalMeterEntries(e.entries)});
}
export function meterAgreement(rule:Pick<MeterRule,'unit'>,source:MeterRecord[]) {
  const buyer=source.find(r=>r.party==='buyer'),merchant=source.find(r=>r.party==='merchant');
  const total=(r:MeterRecord|undefined)=>r?r.entries.reduce((a,v)=>a+BigInt(v.quantity),0n).toString():null;
  const details={buyerUnits:total(buyer),merchantUnits:total(merchant),unit:rule.unit,
    buyerSource:buyer?.id??null,merchantSource:merchant?.id??null};
  const result=(status:string,quantity:string|null=null,differences:string[]=[])=>({...details,status,agreedQuantity:quantity,differences});
  if(source.some(r=>r.unit!==rule.unit))return result('unit-mismatch');
  if(!buyer||!merchant)return result(!buyer&&!merchant?'missing-both':!buyer?'missing-buyer':'missing-merchant');
  if(buyer.sourceRef===merchant.sourceRef)return result('same-source');
  const left=new Map(buyer.entries.map(e=>[e.key,e.quantity])),right=new Map(merchant.entries.map(e=>[e.key,e.quantity]));
  const keys=[...new Set([...left.keys(),...right.keys()])].sort();
  const overlappingConflict=keys.filter(k=>left.has(k)&&right.has(k)&&left.get(k)!==right.get(k));
  if(overlappingConflict.length)return result('quantity-conflict',null,overlappingConflict);
  if(buyer.coverage!=='complete'||merchant.coverage!=='complete')return result('partial-coverage');
  const different=keys.filter(k=>left.get(k)!==right.get(k));
  if(different.length)return result('quantity-conflict',null,different);
  return result('agreed',details.buyerUnits);
}
export function priceMeteredUsage(quantity:string,price:string,rule:MeterRule) {
  const numerator=BigInt(quantity)*BigInt(price),denominator=BigInt(rule.perQuantity);
  const whole=numerator/denominator,remainder=numerator%denominator;
  if(rule.rounding==='up-per-request'&&remainder>0n)return String(whole+1n);
  if(rule.rounding==='nearest-half-up-per-request'&&remainder*2n>=denominator)return String(whole+1n);
  return String(whole);
}
export function investigateMeteredFee(reviewId:string,terms:BillingTerms,item:FeeItem) {
  const observations:{ref:string;digest:string;data:unknown}[]=[];
  const observe=(kind:string,data:unknown)=>{
    const ref='review:'+reviewId+'/request:'+item.requestId+'/'+kind;observations.push({ref,digest:evidenceDigest(data),data});return ref;
  };
  const citations=[observe('terms',{version:terms.version,rule:terms.meter,unitPrice:terms.unitPrice,clause:terms.clause}),
    observe('invoice',{lines:item.invoice.map(l=>l.lineId),billed:item.billed,claimedUnits:item.units,linked:!!item.purchase})];
  for(const e of item.purchase?.meters??[])citations.push(observe('quantity/'+e.party+'/'+e.id,e));
  citations.push(observe('quantity-comparison',{check:item.measurement??null,verifiedAmount:item.expected}));
  const status=item.measurement?.status??'unlinked';
  const reason:Record<string,string>={
    'unlinked':'Identify the original buyer request for these invoice lines.',
    'missing-both':'Request separate buyer and supplier meter exports for the original request.',
    'missing-buyer':'Request the buyer’s meter export with the same charge keys and units as the supplier’s export.',
    'missing-merchant':'Request the supplier’s meter export with the same charge keys and units as the buyer’s export.',
    'unit-mismatch':'Confirm the contract unit and obtain the corresponding meter readings.',
    'same-source':'Obtain an independently maintained meter record from the other party.',
    'partial-coverage':'Request complete coverage for the period and charge keys before pricing this request.',
    'quantity-conflict':'Compare the amounts for the disputed charge keys in the two source exports.',
    'agreed':item.status==='matched'?'The submitted usage and contract arithmetic agree. Finance can review the calculation.':
      'Compare the invoiced quantity and amount against the agreed meter and the contract rounding rule.'};
  return {version:'metered-fee-evidence-v1',reviewId,requestId:item.requestId,stop:'finished',amountDecision:'finance-review',
    steps:observations.map(o=>({action:'inspect',ref:o.ref})),observations,
    recommendation:{outcome:status==='agreed'?(item.status==='matched'?'accept-match':'review-charge'):status,citations,
      draft:'Request '+item.requestId+', agreement '+terms.version+'. '+reason[status]}};
}
