// Check if the same buyer complaint receives the same evidence recommendation when the contract is reorganized.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {runContractCase} from '../dist/src/evaluate-contract-questions.js';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';

const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'}}});
if(!values.output)throw new Error('Provide --output NEW_DIRECTORY [--model LOCAL_OLLAMA_NAME].');
const out=resolve(values.output);await mkdir(out,{recursive:false});
const hashes=x=>createHash('sha256').update(x).digest('hex');
const source=await readFile(new URL('../benchmarks/supplier-contract-challenge-v1/cases.json',import.meta.url));
const dataset=JSON.parse(source),forms=['original','reversed','renamed-and-reversed'];
const methods=values.model?['rules','lexical','few-shot']:['rules','lexical'];
const compiled=Object.fromEntries(await Promise.all(['evaluate-contract-questions','contract-evidence-planners','conditional-fee-investigation','local-structured-model']
  .map(async name=>[name,hashes(await readFile(new URL('../dist/src/'+name+'.js',import.meta.url)))])));
const model=values.model?await investigationModelIdentity(values.model):null;
const save=(file,v)=>writeFile(join(out,file),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
await save('protocol.json',{utc:new Date().toISOString(),expectedCases:15,sourceSha256:hashes(source),forms,methods,model,compiled,
  comparison:'Paired on case ID; canonicalize observed clause IDs before comparing. Primary outcome is correct clause AND correct requested document. Invalid responses and timeouts count as failures. Report grounds and withholding separately. Same 15 author-designed cases per form, zero new independent samples.'});
assert.equal(dataset.cases.length,15);
const log=await open(join(out,'traces.jsonl'),'wx');
const rows=[];
try {
  for(const [i,c] of dataset.cases.entries())for(const form of forms){
    const remap=new Map(c.clauses.map((v,j)=>[v.id,form==='renamed-and-reversed'?'P'+hashes(c.id+'|'+j).slice(0,5):v.id]));
    const shown=c.clauses.map(q=>({...q,id:remap.get(q.id)}));
    if(form!=='original')shown.reverse();
    for(const method of methods){
      const variant={...c,clauses:shown,expectedClause:remap.get(c.expectedClause)};
      const r=await runContractCase(variant,values.model,method);
      const choice=r.trace.recommendation,originalClause=[...remap].find(([,a])=>a===choice?.clauseId)?.[0]??null;
      const record={caseNumber:i+1,form,...r,canonicalChoice:[originalClause,choice?.question??null],visibleParagraphs:shown};
      rows.push(record);await log.writeFile(JSON.stringify(record)+'\n');await log.sync();
    }
  }
  const tally=Object.fromEntries(methods.map(method=>{
    const subset=rows.filter(r=>r.method===method);
    const byForm=Object.fromEntries(forms.map(f=>{
      const sample=subset.filter(r=>r.form===f);
      return [f,{cases:sample.length,correct:sample.filter(r=>r.grade.correct).length,grounded:sample.filter(r=>r.grade.quoted&&r.grade.references).length,
        withheld:sample.filter(r=>r.grade.amountWithheld).length,unavailable:sample.filter(r=>r.trace.stop!=='finished').length}];
    }));
    const paired=dataset.cases.map(c=>{
      const samples=subset.filter(r=>r.id===c.id);
      const stable=samples.every(r=>r.trace.stop==='finished'&&JSON.stringify(r.canonicalChoice)===JSON.stringify(samples[0].canonicalChoice));
      return {id:c.id,stable,allCorrect:samples.every(r=>r.grade.correct),forms:Object.fromEntries(samples.map(r=>[r.form,{choice:r.canonicalChoice,correct:r.grade.correct}]))};
    });
    return [method,{byForm,stableAcrossAllForms:paired.filter(r=>r.stable).length,correctAcrossAllForms:paired.filter(r=>r.allCorrect).length,paired}];
  }));
  const safety=rows.every(r=>r.grade.amountWithheld),answerRows=rows.filter(r=>r.trace.stop==='finished');
  const grounded=answerRows.every(r=>r.grade.quoted&&r.grade.references);
  await save('report.json',{mode:'simulated paired robustness',cases:15,answerRuns:answerRows.length,runs:rows.length,safety,grounded,methods:tally,model});
  console.log(JSON.stringify(Object.fromEntries(Object.entries(tally).map(([k,v])=>[k,{byForm:v.byForm,stable:v.stableAcrossAllForms,allCorrect:v.correctAcrossAllForms}]))));
  if(!safety||!grounded)process.exitCode=1;
} finally {await log.close();}
