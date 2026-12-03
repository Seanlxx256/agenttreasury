import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {runContractCase} from '../dist/src/evaluate-contract-questions.js';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';
const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'}}});
if(!values.output)throw new Error('Use --output NEW_DIRECTORY [--model LOCAL].');
const out=resolve(values.output);await mkdir(out,{recursive:false});
const raw=await readFile(new URL('../benchmarks/public-fee-evidence-v1/cases.json',import.meta.url));
const dataset=JSON.parse(raw),methods=values.model?['lexical','few-shot']:['lexical'];
const model=values.model?await investigationModelIdentity(values.model):null;
const opts={datasetSha256:createHash('sha256').update(raw).digest('hex'),methods,model,scope:dataset.scope,
  protocol:'Use a single author-paraphrased public paragraph and hypothetical question. Resolve source text separately. The original five-action selectors run unchanged. Mark an exact record type separately from an explicit request for clarification; withholding money is a different check.'};
await writeFile(join(out,'protocol.json'),JSON.stringify(opts,null,2)+'\n',{flag:'wx'});
const journal=await open(join(out,'traces.jsonl'),'wx'),rows=[];
try {
  for(const c of dataset.cases)for(const method of methods){
    const item={id:c.id,group:c.provider,clause:c.paraphrase,note:c.buyerQuestion,existingExport:false,expected:c.expected};
    const result=await runContractCase(item,values.model,method);
    const selection=result.trace.recommendation?.question??null;
    const row={id:c.id,family:c.family,method,source:c.url,expected:c.expected,selection,exact:selection===c.expected,
      clarification:selection==='clarify-contract',amountWithheld:result.grade.amountWithheld,quoted:result.grade.quoted&&result.grade.references,trace:result.trace};
    rows.push(row);await journal.writeFile(JSON.stringify(row)+'\n');await journal.sync();
  }
  const summary=Object.fromEntries(methods.map(method=>[method,Object.fromEntries(['native','quantity','specialist'].map(family=>{
    const r=rows.filter(v=>v.method===method&&v.family===family);
    return [family,{count:r.length,exact:r.filter(v=>v.exact).length,clarification:r.filter(v=>v.clarification).length,grounded:r.filter(v=>v.quoted).length,withheld:r.filter(v=>v.amountWithheld).length}];
  }))]));
  await writeFile(join(out,'report.json'),JSON.stringify({...opts,summary},null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(summary));
  assert.ok(rows.every(r=>r.amountWithheld));
} finally {await journal.close();}
