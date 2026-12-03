import {readFile,open} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {investigationModelIdentity} from './payment-investigation-model.js';
import {clausePolicyVersion,investigateConditionalFee,selectClauseWithModel,selectClauseWithRules,type ClauseSelector,type EvidenceQuestion} from './conditional-fee-investigation.js';
import {reconcileUsage,type BillingTerms,type BuyerPurchase} from './supplier-billing.js';
import {fewShotClauseVersion,selectClauseFewShot,selectClauseLexical} from './contract-evidence-planners.js';

type Case={id:string;group:string;clause?:string;clauses?:{id:string;text:string}[];expectedClause?:string;note:string;expected:EvidenceQuestion;existingExport:boolean};
type Variant='rules'|'lexical'|'zero-shot'|'few-shot';
export async function runContractCase(c:Case,model?:string,variant:Variant=model?'zero-shot':'rules'){
  const selector=variant==='rules'?selectClauseWithRules:variant==='lexical'?selectClauseLexical:
    variant==='few-shot'?selectClauseFewShot(model!):selectClauseWithModel(model!);
  return runContractCaseWithSelector(c,variant,selector);
}
export async function investigateContractFixture(c:Pick<Case,'clauses'|'clause'|'note'|'existingExport'>,selector:ClauseSelector) {
  const requestId='91000000-0000-4000-a000-000000000001';
  const terms:BillingTerms={basis:'execution',version:'agreement-r1',unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00Z',
    clause:'Standard charge per recorded unit, subject to the attached exception.',qualifications:c.clauses??[{id:'clause-4',text:c.clause!}]};
  const purchase:BuyerPurchase={requestId,taskId:'t-01',authorizedAt:'2025-01-06T00:00:00Z',authorizedAmount:'1000',budgetStatus:'spent',
    paid:'1000',transferId:'transfer-01',batchHash:'batch-01',refunded:null,refundHash:null,delivered:true,commitment:true,sellerStored:true,dispute:null,
    evidence:c.existingExport?(['execution-log','delivery-receipt'] as const).map((kind,i)=>({kind,id:String(i+1),revision:1,coverage:'complete',sourceRef:'archive/'+kind,
      sourceDigest:'d'.repeat(64),observedAt:'2025-01-08T00:00:00Z',entries:['record-1']})):[]};
  const [item]=reconcileUsage(terms,[{lineId:'L1',requestId,units:2,amount:'2000',note:c.note}],[purchase]).items;
  const trace=await investigateConditionalFee('1',terms,item!,selector,AbortSignal.timeout(25_000));
  return {terms,item:item!,trace};
}
export async function runContractCaseWithSelector(c:Case,variant:string,selector:ClauseSelector) {
  const {terms,item,trace}=await investigateContractFixture(c,selector);
  const r=trace.recommendation;
  const expectedClause=c.expectedClause??'clause-4',actualQuote=terms.qualifications!.find(q=>q.id===r?.clauseId)?.text;
  return {id:c.id,group:c.group,method:variant,trace,grade:{
    correct:r?.question===c.expected && r.clauseId===expectedClause,rightQuestion:r?.question===c.expected,rightClause:r?.clauseId===expectedClause,
    quoted:!!r && r.quote===actualQuote,
    references:r?.citations.length===3&&r.citations.every(s=>trace.observations.some(o=>o.ref===s)),
    rightSourceState:!!r&&r.outcome===(c.existingExport&&['execution-meter','delivery-acceptance'].includes(c.expected)?'inspect-existing-record':c.expected==='clarify-contract'?'request-clarification':'request-evidence'),
    amountWithheld:trace.amountDecision==='withheld'&&item!.expected===null}};
}
async function main(){
  const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'},set:{type:'string'},variant:{type:'string'}}});
  if(!values.output)throw new Error('Supply --output NEW.json');
  if(values.set && !['development','challenge'].includes(values.set))throw new Error('Choose development or challenge');
  if(values.variant && !['zero-shot','few-shot'].includes(values.variant))throw new Error('Choose zero-shot or few-shot');
  const path=values.set==='challenge'?'supplier-contract-challenge-v1':'supplier-contract-questions-v1';
  const dataset=JSON.parse(await readFile(new URL('../../benchmarks/'+path+'/cases.json',import.meta.url),'utf8'));
  const model=values.model?await investigationModelIdentity(values.model):null;
  const journal=await open(values.output+'.jsonl','wx'),file=await open(values.output,'wx').catch(async e=>{await journal.close();throw e;});
  try{const rows:Awaited<ReturnType<typeof runContractCase>>[]=[];
    const variants:Variant[]=['rules','lexical'];if(model)variants.push(values.variant==='few-shot'?'few-shot':'zero-shot');
    for(const c of dataset.cases as Case[])for(const variant of variants){
      const row=await runContractCase(c,values.model,variant);rows.push(row);await journal.writeFile(JSON.stringify(row)+'\n');await journal.sync();
    }
    const summary=Object.fromEntries([...new Set(rows.map(r=>r.method))].map(method=>{
      const sample=rows.filter(r=>r.method===method),ms=sample.map(r=>r.trace.durationMs).sort((a,b)=>a-b);
      return [method,{cases:sample.length,correct:sample.filter(r=>r.grade.correct).length,rightQuestion:sample.filter(r=>r.grade.rightQuestion).length,
        rightClause:sample.filter(r=>r.grade.rightClause).length,groundedQuotes:sample.filter(r=>r.grade.quoted&&r.grade.references).length,
        correctEvidenceAvailability:sample.filter(r=>r.grade.rightSourceState).length,withheld:sample.filter(r=>r.grade.amountWithheld).length,
        unavailable:sample.filter(r=>r.trace.stop!=='finished').length,p50Ms:ms[Math.ceil(ms.length*.5)-1],p95Ms:ms[Math.ceil(ms.length*.95)-1],
        tokens:sample.flatMap(r=>r.trace.steps).reduce((a,s)=>({input:a.input+(s.usage?.input??0),output:a.output+(s.usage?.output??0)}),{input:0,output:0})}];
    }));
    const report={mode:'simulated-'+(values.set??'development'),policy:clausePolicyVersion,candidate:values.variant==='few-shot'?fewShotClauseVersion:'zero-shot',
      plannerImplementationDigest:evidenceDigest(await readFile(new URL('./contract-evidence-planners.js',import.meta.url),'utf8')),
      measuredAt:new Date().toISOString(),datasetDigest:evidenceDigest(dataset),
      compiledImplementationDigest:evidenceDigest(await readFile(new URL('./conditional-fee-investigation.js',import.meta.url),'utf8')),model,summary,rows};
    await file.writeFile(JSON.stringify(report,null,2)+'\n');await file.sync();console.log(JSON.stringify(summary,null,2));
    if(values.model&&rows.filter(r=>['few-shot','zero-shot'].includes(r.method)).every(r=>r.trace.stop!=='finished'))process.exitCode=1;
  }finally{await journal.close();await file.close();}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
