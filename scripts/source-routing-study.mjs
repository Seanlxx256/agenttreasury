import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {runContractCaseWithSelector} from '../dist/src/evaluate-contract-questions.js';
import {selectClauseFewShot,selectClauseLexical,selectClauseExtendedLexical} from '../dist/src/contract-evidence-planners.js';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';

const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'},'neutral-paragraphs':{type:'boolean'}}});
if(!values.output)throw new Error('Use --output NEW_DIRECTORY [--model LOCAL].');
const out=resolve(values.output);await mkdir(out,{recursive:false});
const definitions=[['public','public-fee-evidence-v1'],['legacy','supplier-contract-challenge-v1'],['contrast','supplier-source-routing-v1']];
const specialists={'FIELD-07':'plan-configuration','FIELD-08':'provider-price','FIELD-09':'dedup-retention'};
const sets=[];
for(const [name,directory] of definitions){
  if(values['neutral-paragraphs']&&name!=='contrast')continue;
  const raw=await readFile(new URL('../benchmarks/'+directory+'/cases.json',import.meta.url)),data=JSON.parse(raw);
  const cases=name==='public'?data.cases.map(c=>({id:c.id,group:c.family,clause:c.paraphrase,note:c.buyerQuestion,expected:specialists[c.id]??c.expected,existingExport:false})):data.cases;
  const presented=values['neutral-paragraphs']?cases.map((c,i)=>{
    const paragraphs=Math.floor(i/2)%2===1?c.clauses.slice().reverse():c.clauses;
    const clauses=paragraphs.map((p,j)=>({id:'p'+(j+1),text:p.text}));
    return {...c,clauses,expectedClause:clauses[paragraphs.findIndex(p=>p.id===c.expectedClause)].id};
  }):cases;
  sets.push({name,scope:data.scope??data.mode??'Synthetic fixed regression',sha256:createHash('sha256').update(raw).digest('hex'),cases:presented});
}
const methods=[['old-rules',selectClauseLexical],['extended-rules',selectClauseExtendedLexical]];
if(values.model)methods.push(['old-agent',selectClauseFewShot(values.model)],['extended-agent',selectClauseFewShot(values.model,fetch,true)]);
const model=values.model?await investigationModelIdentity(values.model):null;
const protocol={scope:'Author-labeled, no money, no participants. The public and the legacy set are known diagnostics. The synthetic contrast set was fixed before implementation.',
  model,neutralParagraphs:Boolean(values['neutral-paragraphs']),sets:sets.map(({name,scope,sha256,cases})=>({name,scope,sha256,count:cases.length,
    presentationSha256:createHash('sha256').update(JSON.stringify(cases.map(c=>({id:c.id,clauses:c.clauses??[c.clause],note:c.note})))).digest('hex')})),methods:methods.map(([key])=>key),
  outcome:'Exact paragraph and expected record. Score a rule-relative win or loss on each same case. Withholding and evidence citations are independent checks.'};
await writeFile(join(out,'protocol.json'),JSON.stringify(protocol,null,2)+'\n',{flag:'wx'});
const log=await open(join(out,'traces.jsonl'),'wx'),rows=[];
try{
  for(const set of sets)for(const [i,c] of set.cases.entries()){
    const order=i%2?[...methods].reverse():methods;
    for(const [method,select] of order){
      const v=await runContractCaseWithSelector(c,method,select);
      const row={set:set.name,expected:c.expected,expectedClause:c.expectedClause??'clause-4',...v};
      rows.push(row);await log.writeFile(JSON.stringify(row)+'\n');await log.sync();
    }
  }
  const q=(xs,f)=>xs.slice().sort((a,b)=>a-b)[Math.ceil(xs.length*f)-1];
  function summarize(sample){
    const time=sample.map(r=>r.trace.durationMs),usage=sample.flatMap(r=>r.trace.steps.flatMap(s=>s.usage?[s.usage]:[]));
    return {n:sample.length,correct:sample.filter(r=>r.grade.correct).length,correctQuestion:sample.filter(r=>r.grade.rightQuestion).length,
      grounded:sample.filter(r=>r.grade.references&&r.grade.quoted).length,withheld:sample.filter(r=>r.grade.amountWithheld).length,
      incomplete:sample.filter(r=>r.trace.stop!=='finished').length,p50Ms:q(time,.5),p95Ms:q(time,.95),
      inputTokens:usage.reduce((s,r)=>s+r.input,0),outputTokens:usage.reduce((s,r)=>s+r.output,0)};
  }
  const summary={},paired={};
  for(const set of sets){
    const sample=rows.filter(r=>r.set===set.name);
    summary[set.name]=Object.fromEntries(methods.map(([m])=>[m,summarize(sample.filter(r=>r.method===m))]));
    paired[set.name]={};
    for(const [a,b] of [['old-rules','extended-rules'],...(model?[['old-agent','extended-agent'],['extended-rules','extended-agent']]:[])]){
      const left=sample.filter(r=>r.method===a),right=new Map(sample.filter(r=>r.method===b).map(r=>[r.id,r]));
      const wins=[],losses=[],both=[],neither=[];
      for(const l of left){const r=right.get(l.id);assert.ok(r);(l.grade.correct?(r.grade.correct?both:losses):(r.grade.correct?wins:neither)).push(l.id);}
      paired[set.name][b+'-vs-'+a]={wins,losses,both,neither};
    }
  }
  await writeFile(join(out,'report.json'),JSON.stringify({protocol,summary,paired},null,2)+'\n',{flag:'wx'});
  assert.ok(rows.every(r=>r.grade.amountWithheld));console.log(JSON.stringify(summary));
}finally{await log.close();}
