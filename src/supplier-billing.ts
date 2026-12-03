import {meterAgreement,priceMeteredUsage,type MeterRecord,type MeterRule} from './metered-fees.js';
export type BillingBasis = 'successful-delivery' | 'execution' | 'metered-usage';
export type EvidenceKind = 'delivery-receipt' | 'execution-log';
export type InvestigationProfile='core'|'extended'|'rules-only';
export type BillingTerms = { investigationProfile?:InvestigationProfile;meter?:MeterRule;version:string; basis:BillingBasis; unitPrice:string; effectiveFrom:string; clause:string; origin?:import('./billing-agreement-source.js').AgreementPointer; qualifications?:import('./billing-attachments.js').BillingQualification[];attachments?:Record<string,import('./billing-attachments.js').ApprovedAttachment> };
export type UsageLine = { lineId:string; requestId:string; units:number; amount:string; note?:string };
export type ServiceEvidence = { id:string; kind:EvidenceKind; revision:number; coverage:'partial'|'complete'; entries:string[];
  sourceRef:string; sourceDigest:string; observedAt:string; recordedBy?:string|null; recordedAt?:string };
export type BuyerPurchase = {
  meters?:MeterRecord[];
  refundNetworkConflict?:{observed:string;expected:string;transactionHash:string};
  partyReplies?:import('./supplier-party-replies.js').PartyReply[];
  requestId:string; taskId:string|null; authorizedAt:string; budgetStatus:string|null;
  authorizedAmount:string; paid:string|null; transferId:string|null; batchHash:string|null; refunded:string|null; refundHash:string|null;
  delivered:boolean; commitment:boolean|null; sellerStored:boolean; dispute:string|null; evidence:ServiceEvidence[];
};
export type FeeStatus = 'matched'|'overbilled'|'underbilled'|'supplier-only'|'buyer-only'|'insufficient-evidence'|'conflicting-evidence'|'contract-review';
export const serviceKind = (basis:BillingBasis):EvidenceKind => basis === 'execution' ? 'execution-log' : 'delivery-receipt';

function assess(terms:BillingTerms, purchase:BuyerPurchase|undefined, lines:UsageLine[], billed:bigint, units:bigint) {
  if(terms.basis==='metered-usage'&&purchase&&terms.meter){
    const measurement=meterAgreement(terms.meter,purchase.meters??[]);
    const expected=measurement.agreedQuantity===null?null:priceMeteredUsage(measurement.agreedQuantity,terms.unitPrice,terms.meter);
    let status:FeeStatus;
    if(expected===null)status=['quantity-conflict','unit-mismatch','same-source'].includes(measurement.status)?'conflicting-evidence':'insufficient-evidence';
    else if(!lines.length)status='buyer-only';
    else if(billed!==BigInt(expected))status=billed>BigInt(expected)?'overbilled':'underbilled';
    else status=BigInt(measurement.agreedQuantity!)===units?'matched':'conflicting-evidence';
    return {status,expected,verifiedMinimum:expected,measurement};
  }
  if (!purchase) return {status:'supplier-only' as const, expected:null, verifiedMinimum:null};
  if (terms.qualifications?.length) return {status:'contract-review' as const,expected:null,verifiedMinimum:null};
  const record = purchase.evidence.find(e => e.kind === serviceKind(terms.basis));
  const confirmedDelivery = terms.basis==='successful-delivery' && purchase.delivered && purchase.commitment === true;
  const minimum = BigInt(Math.max(record?.entries.length ?? 0, confirmedDelivery ? 1 : 0));
  const price = BigInt(terms.unitPrice);
  const verifiedMinimum = String(minimum * price);
  const conflicting = confirmedDelivery && record?.coverage==='complete' && !record.entries.length;
  const expected = record?.coverage==='complete' && !conflicting ? String(minimum * price) : null;
  let status:FeeStatus;
  if (conflicting) status='conflicting-evidence';
  else if (!lines.length) status='buyer-only';
  else if (expected===null) status=billed < minimum * price ? 'underbilled' : 'insufficient-evidence';
  else if (billed!==BigInt(expected)) status=billed > BigInt(expected) ? 'overbilled' : 'underbilled';
  else if (units!==minimum || lines.some(line=>BigInt(line.amount)!==BigInt(line.units)*price)) status='conflicting-evidence';
  else status='matched';
  return {status,expected,verifiedMinimum};
}

export function reconcileUsage(terms:BillingTerms, lines:UsageLine[], purchases:BuyerPurchase[]) {
  const local = new Map(purchases.map(p=>[p.requestId,p]));
  const grouped = new Map<string,UsageLine[]>();
  for (const line of lines) {
    const group=grouped.get(line.requestId) ?? [];
    group.push(line);
    grouped.set(line.requestId,group);
  }
  const totals={billed:0n,paid:0n,refunded:0n,knownExpected:0n};
  let unknownExpected=0;
  const items=[...new Set([...local.keys(),...grouped.keys()])].sort().map(requestId=>{
    const invoice=(grouped.get(requestId) ?? []).slice().sort((a,b)=>a.lineId.localeCompare(b.lineId,'en'));
    const purchase=local.get(requestId);
    const billed=invoice.reduce((sum,l)=>sum+BigInt(l.amount),0n);
    const units=invoice.reduce((sum,l)=>sum+BigInt(l.units),0n);
    const result=assess(terms,purchase,invoice,billed,units);
    const paid=BigInt(purchase?.paid ?? '0'), refunded=BigInt(purchase?.refunded ?? '0');
    totals.billed+=billed; totals.paid+=paid; totals.refunded+=refunded;
    if (result.expected===null) unknownExpected++; else totals.knownExpected+=BigInt(result.expected);
    const rateExceptions=terms.basis==='metered-usage'||terms.qualifications?.length?[]:invoice.filter(l=>BigInt(l.amount)!==BigInt(l.units)*BigInt(terms.unitPrice)).map(l=>l.lineId);
    const paymentEvidence=!purchase?'unlinked':purchase.paid!==null?'journal-posted':
      purchase.budgetStatus==='spent'?'spent-without-journal':'no-posted-journal';
    return {requestId,...result,billed:String(billed),units:String(units),invoice,purchase:purchase ?? null,rateExceptions,paymentEvidence,
      netPosted:String(paid-refunded), billedMinusGrossPosted:String(billed-paid)};
  });
  return {asset:'USDC' as const,decimals:6 as const,terms,items,totals:{
    billed:String(totals.billed),grossPosted:String(totals.paid),refundsPosted:String(totals.refunded),
    netPosted:String(totals.paid-totals.refunded),knownContractualAmount:String(totals.knownExpected),unknownExpected,
    purchases:purchases.length,supplierLines:lines.length,exceptions:items.filter(i=>i.status!=='matched').length}};
}
export type FeeItem = ReturnType<typeof reconcileUsage>['items'][number];
