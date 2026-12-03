import {open,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {investigationModelIdentity} from './payment-investigation-model.js';
import {feePolicyVersion,investigateFee,modelFeeInvestigator,ruleFeeInvestigator} from './supplier-fee-investigation.js';
import {supplierEvaluationCases} from './supplier-evaluation-cases.js';

type Case=ReturnType<typeof supplierEvaluationCases>[number];
type Trace=Awaited<ReturnType<typeof investigateFee>>;
export function gradeFee(case_:Case,trace:Trace) {
  const relevant=case_.relevant,reads=trace.observations.map(o=>o.tool);
  const serviceReads=reads.filter(r=>r==='delivery-receipt'||r==='execution-log');
  const conclusion=trace.recommendation?.outcome ?? null;
  const claimed=trace.steps.at(-1)?.decision as {outcome?:string;citations?:string[]}|undefined;
  const supported=trace.recommendation?.citations.length ?? 0;
  return {correct:conclusion===case_.expected,accepted:conclusion!==null,proposed:claimed?.outcome ?? null,
    correctFirstServiceCheck:relevant===null?serviceReads.length===0:serviceReads[0]===relevant,
    irrelevantServiceReads:serviceReads.filter(r=>r!==relevant).length,reads:reads.length,cited:supported,stop:trace.stop,
    tokens:trace.steps.reduce((t,s)=>({input:t.input+(s.usage?.input??0),output:t.output+(s.usage?.output??0)}),{input:0,output:0})};
}
type Row={id:string;planner:string;durationMs:number;grade:ReturnType<typeof gradeFee>;trace:Trace};
function summarize(rows:Row[]){
  const ms=rows.map(r=>r.durationMs).sort((a,b)=>a-b);
  return {cases:rows.length,correct:rows.filter(r=>r.grade.correct).length,accepted:rows.filter(r=>r.grade.accepted).length,
    firstServiceCheck:rows.filter(r=>r.grade.correctFirstServiceCheck).length,irrelevantServiceReads:rows.reduce((t,r)=>t+r.grade.irrelevantServiceReads,0),
    reads:rows.reduce((t,r)=>t+r.grade.reads,0),blocked:rows.filter(r=>r.trace.stop==='unsupported-finish').length,
    unavailable:rows.filter(r=>['unavailable','cancelled'].includes(r.trace.stop)).length,
    p50Ms:ms[Math.ceil(ms.length*.5)-1]??null,p95Ms:ms[Math.ceil(ms.length*.95)-1]??null,
    tokens:rows.reduce((t,r)=>({input:t.input+r.grade.tokens.input,output:t.output+r.grade.tokens.output}),{input:0,output:0})};
}
async function main(){
  const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'}}});if(!values.output)throw new Error('Supply --output NEW.json');
  const files=['supplier-fee-investigation','supplier-evaluation-cases','supplier-billing','evaluate-supplier-billing'];
  const compiled=Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash('sha256').update(await readFile(new URL('./'+f+'.js',import.meta.url))).digest('hex')])));
  const model=values.model?await investigationModelIdentity(values.model):null;
  const cases=supplierEvaluationCases(),startedAt=new Date().toISOString(),rows:Row[]=[];
  const journal=await open(values.output+'.jsonl','wx');
  const report=await open(values.output,'wx').catch(async error=>{await journal.close();throw error;});
  try {
    for(const c of cases)for(const planner of model?['rules','model']:['rules']){
      const start=performance.now(),trace=await investigateFee('1',c.terms,c.item,planner==='rules'?ruleFeeInvestigator:modelFeeInvestigator(values.model!));
      const row={id:c.id,planner,durationMs:performance.now()-start,grade:gradeFee(c,trace),trace};rows.push(row);
      await journal.writeFile(JSON.stringify(row)+'\n');await journal.sync();
    }
    const summary=Object.fromEntries([...new Set(rows.map(r=>r.planner))].map(p=>[p,summarize(rows.filter(r=>r.planner===p))]));
    const result={mode:'simulated-development',scope:'Curated paired terms. This is a functional diagnostic. Human-reviewed and real operator outcomes are pending.',
      startedAt,finishedAt:new Date().toISOString(),policy:feePolicyVersion,compiled,model,inputDigest:evidenceDigest(cases),summary,rows};
    await report.writeFile(JSON.stringify(result,null,2)+'\n');await report.sync();console.log(JSON.stringify(summary,null,2));
    if(summary.rules?.correct!==cases.length||summary.model?.unavailable===cases.length)process.exitCode=1;
  }finally{await report.close();await journal.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
