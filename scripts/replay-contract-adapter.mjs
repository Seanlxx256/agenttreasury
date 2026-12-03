import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,open} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {runContractCaseWithSelector} from '../dist/src/evaluate-contract-questions.js';
import {selectClauseLexical} from '../dist/src/contract-evidence-planners.js';
import {evidenceQuestions} from '../dist/src/conditional-fee-investigation.js';

const {values}=parseArgs({options:{dataset:{type:'string'},scored:{type:'string'},output:{type:'string'}}});
if(!values.dataset||!values.scored||!values.output)throw new Error('Supply --dataset DIRECTORY --scored DIRECTORY --output NEW.json');
const load=async path=>JSON.parse(await readFile(path,'utf8'));
const text=await readFile(join(values.dataset,'test-cases.json'),'utf8'),cases=JSON.parse(text);
const manifest=await load(join(values.dataset,'manifest.json')),scores=await load(join(values.scored,'report.json'));
const hash=createHash('sha256').update(text).digest('hex');assert.equal(hash,manifest.splits.test.sha256);assert.equal(hash,scores.testSha256);
const rows=[];
const out=await open(values.output,'wx'),log=await open(values.output+'.jsonl','wx');
try{
  for(const method of ['lexical','base','adapter']){
    const predictions=method==='lexical'?[]:(await readFile(join(values.scored,method+'.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
    assert.ok(method==='lexical'||predictions.length===cases.length);
    for(const [i,c] of cases.entries()){
      const prediction=predictions[i];
      if(prediction)assert.equal(prediction.case,c.id);
      const selector=method==='lexical'?selectClauseLexical:async source=>{
        assert.deepEqual(source.clauses,c.clauses);assert.deepEqual(source.statements.map(s=>s.text),[c.note]);
        const option=prediction.selected.charCodeAt(0)-65;assert.ok(option>=0&&option<15);
        return {selection:{clauseId:source.clauses[Math.floor(option/5)].id,question:evidenceQuestions[option%5]}};
      };
      const row=await runContractCaseWithSelector({...c,group:c.family,existingExport:i%2===0},method,selector);
      if(prediction)assert.equal(row.grade.correct,prediction.correct);
      rows.push(row);await log.writeFile(JSON.stringify(row)+'\n');
    }
    await log.sync();
  }
  const summary=Object.fromEntries(['lexical','base','adapter'].map(m=>{
    const items=rows.filter(r=>r.method===m);
    return [m,{cases:items.length,joint:items.filter(r=>r.grade.correct).length,clause:items.filter(r=>r.grade.rightClause).length,
      document:items.filter(r=>r.grade.rightQuestion).length,cited:items.filter(r=>r.grade.references&&r.grade.quoted).length,
      withheld:items.filter(r=>r.grade.amountWithheld).length,sourceState:items.filter(r=>r.grade.rightSourceState).length}];
  }));
  await out.writeFile(JSON.stringify({kind:'synthetic adapter replay on frozen family split',testSha256:hash,adapterSha256:scores.adapterSha256,
    inferenceScope:'The recorded constrained model selection is replayed through the real conditional investigation and draft generation.',
    humanReviewed:false,summary},null,2)+'\n');console.log(JSON.stringify(summary));
}finally{await log.close();await out.close();}
