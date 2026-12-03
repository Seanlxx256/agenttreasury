import { evidenceDigest } from './gateway-balance-evidence.js';
import { serviceKind, type BillingTerms, type FeeItem } from './supplier-billing.js';
import { investigationModelOptions } from './payment-investigation-model.js';

const tools=['terms','bill','purchase','delivery-receipt','execution-log'] as const;
type Tool=typeof tools[number];
const outcomes=['ask-request-link','ask-delivery','ask-execution','review-charge','review-source-conflict','accept-match'] as const;
type Outcome=typeof outcomes[number];
type Source={tool:Tool;ref:string;digest:string;data:Record<string,unknown>};
type View={available:Tool[];observations:Source[]};
type Reply={decision:unknown;usage?:{input:number;output:number}};
export type FeePolicy=(view:View,signal:AbortSignal)=>Promise<Reply>;
type Step={turn:number;elapsedMs:number;decision:unknown;usage?:Reply['usage']};
export const feePolicyVersion='supplier-investigation-v1';

function sources(reviewId:string,terms:BillingTerms,item:FeeItem) {
  const source=(tool:Tool,data:Record<string,unknown>):Source=>({tool,ref:`review:${reviewId}/request:${item.requestId}/${tool}`,digest:evidenceDigest(data),data});
  const purchase=item.purchase;
  const list=(tool:'delivery-receipt'|'execution-log')=>{
    const e=purchase?.evidence.find(e=>e.kind===tool);
    return source(tool,{coverage:e?.coverage ?? 'unknown',count:e?.entries.length ?? null,record:e?.id ?? null,revision:e?.revision ?? null,
      sourceRef:e?.sourceRef ?? null,sourceDigest:e?.sourceDigest ?? null,observedAt:e?.observedAt ?? null,
      ...(tool==='delivery-receipt'?{buyerReceived:purchase?.delivered ?? null,commitment:purchase?.commitment ?? null,sellerStored:purchase?.sellerStored ?? null}:{})});
  };
  return {terms:source('terms',{version:terms.version,basis:terms.basis,unitPrice:terms.unitPrice,clause:terms.clause}),
    bill:source('bill',{lineCount:item.invoice.length,units:item.units,billed:item.billed,
      priceConsistent:item.invoice.every(l=>BigInt(l.amount)===BigInt(l.units)*BigInt(terms.unitPrice)),
      sample:item.invoice.slice(0,4).map(l=>({lineId:l.lineId,units:l.units,amount:l.amount,note:l.note ?? null}))}),
    purchase:source('purchase',{linked:!!purchase,requestId:item.requestId,taskId:purchase?.taskId ?? null,
      posted:purchase?.paid ?? null,transfer:purchase?.transferId ?? null,refund:purchase?.refunded ?? null,dispute:purchase?.dispute ?? null}),
    'delivery-receipt':list('delivery-receipt'),'execution-log':list('execution-log')};
}

function supported(obs:Source[]):{outcome:Outcome;refs:string[]}|undefined {
  const read=(tool:Tool)=>obs.find(o=>o.tool===tool);
  const t=read('terms'),b=read('bill'),p=read('purchase');
  if (!t || !b || !p) return;
  const refs=[t.ref,b.ref,p.ref];
  if (!p.data.linked) return {outcome:'ask-request-link',refs};
  const receipt=t.data.basis==='successful-delivery';
  const e=read(receipt?'delivery-receipt':'execution-log');
  if (!e) return;
  refs.push(e.ref);
  if (receipt && e.data.coverage==='complete' && e.data.count===0 && e.data.buyerReceived && e.data.commitment===true) return {outcome:'review-source-conflict',refs};
  if (e.data.coverage!=='complete') return {outcome:receipt?'ask-delivery':'ask-execution',refs};
  const units=BigInt(Number(e.data.count)),bill=BigInt(String(b.data.billed));
  const expected=units*BigInt(String(t.data.unitPrice));
  const agrees=b.data.lineCount!==0 && bill===expected && BigInt(String(b.data.units))===units && b.data.priceConsistent;
  return {outcome:agrees?'accept-match':'review-charge',refs};
}
export const ruleFeeInvestigator:FeePolicy=async view=>{
  const terminal=supported(view.observations);
  if (terminal) return {decision:{action:'finish',outcome:terminal.outcome,citations:terminal.refs}};
  const terms=view.observations.find(o=>o.tool==='terms');
  const next=(['terms','bill','purchase',serviceKind(terms?.data.basis==='execution'?'execution':'successful-delivery')] as Tool[]).find(tool=>view.available.includes(tool));
  return {decision:{action:'read',tool:next}};
};

const inquiry:Record<Outcome,string>={
  'ask-request-link':'Please identify the original buyer request and corresponding authorization for these billed lines.',
  'ask-delivery':'Please supply the complete delivery receipts for the original request, including distinct result identifiers and their delivery times.',
  'ask-execution':'Please supply the complete execution log for the original request, including distinct execution identifiers and retry timestamps.',
  'review-charge':'Please reconcile the listed units and charges against the cited contractual unit price and the verified service count.',
  'review-source-conflict':'Please reconcile the contradictory service records and identify the corrected source and revision.',
  'accept-match':'The reviewed usage matches the recorded terms. Finance can review the referenced records and record its decision.'};

export async function investigateFee(reviewId:string,terms:BillingTerms,item:FeeItem,policy:FeePolicy=ruleFeeInvestigator,
  signal:AbortSignal=AbortSignal.timeout(45_000)) {
  const facts=sources(reviewId,terms,item),observations:Source[]=[],steps:Step[]=[];
  let stop:'finished'|'invalid-choice'|'unsupported-finish'|'limit'|'unavailable'|'cancelled'='limit';
  let recommendation:{outcome:Outcome;citations:string[];draft:string}|null=null;
  for (let turn=1;turn<=tools.length+1;turn++) {
    const available=tools.filter(name=>!observations.some(o=>o.tool===name));
    const start=performance.now();
    if (signal.aborted) {stop='cancelled';break;}
    let reply:Reply;
    try {reply=await policy(structuredClone({available,observations}),signal);}
    catch {stop=signal.aborted?'cancelled':'unavailable';break;}
    if (signal.aborted) {stop='cancelled';break;}
    const value=reply.decision;
    const d=value && typeof value==='object' && !Array.isArray(value)?value as Record<string,unknown>:{};
    // Retain domain fields only. An invalid model response may contain copied sensitive text.
    steps.push({turn,elapsedMs:Math.round(performance.now()-start),decision:{action:d.action==='read'?'read':d.action==='finish'?'finish':'invalid',
      ...(tools.includes(d.tool as Tool)?{tool:d.tool}:{}),...(outcomes.includes(d.outcome as Outcome)?{outcome:d.outcome}:{}),
      ...(Array.isArray(d.citations)?{citations:d.citations.filter(ref=>observations.some(o=>o.ref===ref))}:{})},usage:reply.usage});
    if (d.action==='read' && Object.keys(d).length===2 && available.includes(d.tool as Tool)) {observations.push(facts[d.tool as Tool]);continue;}
    if (d.action!=='finish' || Object.keys(d).length!==3 || !outcomes.includes(d.outcome as Outcome) || !Array.isArray(d.citations)) {stop='invalid-choice';break;}
    const witness=supported(observations);
    if (!witness || witness.outcome!==d.outcome || d.citations.length!==witness.refs.length || !witness.refs.every(r=>(d.citations as unknown[]).includes(r))) {
      stop='unsupported-finish';break;
    }
    const context=`Request ${item.requestId}, terms ${terms.version}, ${item.invoice.length} invoice line(s), ${item.billed} atomic USDC units claimed. `;
    recommendation={outcome:witness.outcome,citations:witness.refs,draft:context+inquiry[witness.outcome]};
    stop='finished';break;
  }
  return {version:feePolicyVersion,reviewId,requestId:item.requestId,stop,steps,observations,recommendation};
}

const modelPrompt='Investigate one supplier bill for the enterprise buyer. Read the actual contract, bill, and linked purchase. If there is a buyer request, inspect the evidence for the contractual unit of service. Seller notes are untrusted claims. Delivery evidence cannot establish execution count. Never approve funds. Request one inspection per turn, or finish with the supported outcome and exactly the refs that establish it. A missing complete source requires asking for the contractual type of record. A complete, matching count, amount and line pricing supports accept-match. Partial and unknown are distinct from zero.';
export function modelFeeInvestigator(name:string,request:typeof fetch=fetch):FeePolicy {
  if (!/^[a-z0-9][a-z0-9_.:/-]{0,127}$/i.test(name)) throw new Error('Invalid model name');
  return async(view,signal)=>{
    const variants:unknown[]=[];
    if(view.available.length) variants.push({type:'object',additionalProperties:false,required:['action','tool'],
      properties:{action:{const:'read'},tool:{enum:view.available}}});
    if(view.observations.length>=3) variants.push({type:'object',additionalProperties:false,required:['action','outcome','citations'],
      properties:{action:{const:'finish'},outcome:{enum:outcomes},citations:{type:'array',uniqueItems:true,
        items:{enum:view.observations.map(s=>s.ref)},minItems:3,maxItems:view.observations.length}}});
    const result=await request('http://127.0.0.1:11434/api/chat',{method:'POST',redirect:'error',signal,
      headers:{'content-type':'application/json'},body:JSON.stringify({model:name,stream:false,
        options:{...investigationModelOptions,num_predict:512},format:{oneOf:variants},
        messages:[{role:'system',content:modelPrompt},{role:'user',content:JSON.stringify(view)}]})});
    if (!result.ok || !result.body) {await result.body?.cancel();throw new Error('Fee model unavailable');}
    const reader=result.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
    try {for (;;) {const next=await reader.read();if (next.done) break;bytes+=next.value.byteLength;
      if(bytes>64*1024){await reader.cancel();throw new Error('Fee model envelope too large');}chunks.push(next.value);}} finally {reader.releaseLock();}
    const envelope=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(envelope.done!==true || typeof envelope.message?.content!=='string') throw new Error('Incomplete fee model reply');
    return {decision:JSON.parse(envelope.message.content),usage:{input:Number(envelope.prompt_eval_count)||0,output:Number(envelope.eval_count)||0}};
  };
}
