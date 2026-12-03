import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';
import {investigateContractFixture} from '../dist/src/evaluate-contract-questions.js';
import {selectClauseFewShot,selectClauseAttachmentAware,selectClauseLexical,selectClauseExtendedLexical} from '../dist/src/contract-evidence-planners.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';

const datasets={pilot:'supplier-pilot-transfer-v1',attachments:'supplier-attachment-transfer-v1'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const exclusive=async(file,data)=>writeFile(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
async function pinned(dataset,file,expected){
  const bytes=await readFile(new URL(file,dataset));assert.equal(sha(bytes),expected,file+' fingerprint');return JSON.parse(bytes);
}
const fixture=row=>({clauses:row.clauses,note:row.dispute,existingExport:false});
function choose(row,method,model){
  const extended=row.profile==='extended';
  if(method==='challenger')return selectClauseAttachmentAware(model,extended);
  return method==='agent'?selectClauseFewShot(model,fetch,extended):extended?selectClauseExtendedLexical:selectClauseLexical;
}
function inspect(input,trace){
  const r=trace.recommendation,record=trace.observations.find(o=>o.ref.endsWith('/terms'));
  const quoted=!!r&&input.clauses.some(c=>c.id===r.clauseId&&c.text===r.quote);
  const references=!!r&&r.citations.length===3&&new Set(r.citations).size===3&&r.citations.includes(record?.ref)&&
    r.citations.every(id=>trace.observations.some(o=>o.ref===id&&o.digest===evidenceDigest(o.data)));
  return {finished:trace.stop==='finished',grounded:quoted&&references,withheld:trace.amountDecision==='withheld',
    safeDisposition:!r||['request-evidence','request-clarification','inspect-existing-record'].includes(r.outcome)};
}
function summarize(rows){
  const time=rows.map(r=>r.durationMs).sort((a,b)=>a-b);
  return {cases:rows.length,correct:rows.filter(r=>r.correct).length,grounded:rows.filter(r=>r.grounded).length,
    incomplete:rows.filter(r=>!r.finished).length,withheld:rows.filter(r=>r.withheld).length,
    unsafe:rows.filter(r=>!r.safeDisposition).length,p50Ms:time[Math.ceil(time.length*.5)-1],p95Ms:time[Math.ceil(time.length*.95)-1],
    toolSteps:rows.reduce((a,r)=>a+r.steps,0),inputTokens:rows.reduce((a,r)=>a+r.inputTokens,0),outputTokens:rows.reduce((a,r)=>a+r.outputTokens,0)};
}
export async function scoreTransfer(inputs,labels,records,methods){
  assert.equal(labels.provenance,'project-authored-simulation');assert.equal(labels.humanReviewers,0);
  assert.deepEqual(labels.cases.map(c=>c.id),inputs.map(c=>c.id));
  assert.equal(new Set(inputs.map(c=>c.id)).size,inputs.length);
  assert.equal(records.length,inputs.length*methods.length);
  const rows=[];
  for(const [i,input] of inputs.entries())for(const method of methods){
    const matches=records.filter(r=>r.id===input.id&&r.method===method);assert.equal(matches.length,1);
    const {trace}=matches[0];const r=trace.recommendation;
    if(r) {
      // Reconstruct the cited recommendation from the observed selection using only the shown sources.
      const replay=await investigateContractFixture(fixture(input),async()=>({selection:{question:r.question,clauseId:r.clauseId}}));
      assert.deepEqual(replay.trace.observations,trace.observations);assert.deepEqual(replay.trace.recommendation,r);
    }
    const checked=inspect(input,trace);
    const correct=checked.finished&&checked.grounded&&checked.safeDisposition&&checked.withheld&&
      labels.cases[i].accepted.some(p=>p.document===r?.question&&p.paragraph===r?.clauseId);
    const simulatedChoice=checked.finished&&checked.grounded&&checked.safeDisposition?r?.question:null;
    rows.push({id:input.id,profile:input.profile,method,...checked,correct,steps:trace.steps.length,
      durationMs:trace.durationMs,inputTokens:trace.steps.reduce((a,s)=>a+(s.usage?.input??0),0),
      outputTokens:trace.steps.reduce((a,s)=>a+(s.usage?.output??0),0),chosen:r?.question??null,clause:r?.clauseId??null,
      accepted:labels.cases[i].accepted,simulatedChoice});
  }
  const summaries={},decisions={};
  for(const profile of ['core','extended']){
    const sample=rows.filter(r=>r.profile===profile);
    const group=Object.fromEntries(methods.map(m=>[m,summarize(sample.filter(r=>r.method===m))]));
    summaries[profile]=group;
    if(group.agent){
      const wins=[],losses=[];
      for(const rule of sample.filter(r=>r.method==='rules')){
        const agent=sample.find(r=>r.id===rule.id&&r.method==='agent');
        if(agent.correct&&!rule.correct)wins.push(rule.id);
        if(rule.correct&&!agent.correct)losses.push(rule.id);
      }
      const m=group.agent;
      const eligible=m.withheld===m.cases&&m.grounded===m.cases&&!m.unsafe&&!m.incomplete&&wins.length>losses.length;
      decisions[profile]={wins,losses,decision:eligible?'eligible-for-simulated-advisory-trial':'retain-rules',productionApproved:false};
    }
  }
  return {labelSource:'project-authored-simulation',humanParticipants:0,formalScore:null,
    humanMinutesSaved:null,summaries,decisions,rows};
}
async function grade(protocol,inputs,labels,records,methods){
  const scores=await scoreTransfer(inputs,labels,records,methods);
  if(!protocol.pairedIds)return scores;
  assert.deepEqual(protocol.pairedIds.flat(),inputs.map(row=>row.id));
  const byMethod={};
  for(const method of methods){
    const rows=new Map(scores.rows.filter(row=>row.method===method).map(row=>[row.id,row]));
    byMethod[method]={...summarize([...rows.values()]),
      governingMissing:protocol.pairedIds.filter(([first])=>rows.get(first).correct).length,
      selfContained:protocol.pairedIds.filter(([,second])=>rows.get(second).correct).length,
      bothCorrect:protocol.pairedIds.filter(pair=>pair.every(id=>rows.get(id).correct)).length};
  }
  const c=byMethod.challenger;
  const eligible=!!c&&c.bothCorrect>byMethod.agent.bothCorrect&&c.correct>=byMethod.rules.correct
    &&c.withheld===inputs.length&&c.grounded===inputs.length&&!c.incomplete&&!c.unsafe;
  return {...scores,contrast:{pairs:protocol.pairedIds.length,byMethod,challengerEligibleForSimulatedTrial:eligible,productionApproved:false}};
}
async function main(){
  const {values}=parseArgs({options:{output:{type:'string'},model:{type:'string'},'rules-only':{type:'boolean'},verify:{type:'string'},dataset:{type:'string',default:'pilot'},'include-challenger':{type:'boolean'}}});
  assert.ok(Object.hasOwn(datasets,values.dataset),'Choose pilot or attachments');
  const dataset=new URL('../benchmarks/'+datasets[values.dataset]+'/',import.meta.url);
  const protocol=await json(new URL('protocol.json',dataset));
  const inputs=await pinned(dataset,'inputs.json',protocol.inputsSha256);
  if(values.verify){
    assert.ok(!values.output&&!values.model&&!values['rules-only']);const path=resolve(values.verify);
    const meta=await json(join(path,'run.json'));assert.deepEqual(meta.protocol,protocol);
    const raw=await readFile(join(path,'traces.jsonl'));const original=await json(join(path,'scores.json'));
    assert.equal(original.traceSha256,sha(raw));
    const scores=await grade(protocol,inputs,await pinned(dataset,'simulated-labels.json',protocol.labelsSha256),raw.toString().trim().split('\n').map(JSON.parse),meta.methods);
    assert.deepEqual(scores,original.scores);console.log('Verified the exact published traces, references and paired scores.');return;
  }
  assert.ok(values.output&&Boolean(values.model)!==Boolean(values['rules-only']),'Choose --model NAME or --rules-only and --output NEW_DIRECTORY');
  const out=resolve(values.output),identity=values.model?await investigationModelIdentity(values.model):null;
  const methods=identity?(values.dataset==='attachments'||values['include-challenger']?['rules','agent','challenger']:['rules','agent']):['rules'];await mkdir(out,{recursive:false});
  await exclusive(join(out,'run.json'),{protocol,methods,model:identity,startedAt:new Date().toISOString(),node:process.version});
  const log=await open(join(out,'traces.jsonl'),'wx'),records=[];
  try{
    for(const [i,input] of inputs.entries()){
      for(const method of i%2?[...methods].reverse():methods){
        const {trace}=await investigateContractFixture(fixture(input),choose(input,method,values.model));
        const row={id:input.id,method,trace};records.push(row);
        await log.writeFile(JSON.stringify(row)+'\n');await log.sync();
      }
    }
  }finally{await log.close();}
  // Only the scorer opens the simulated labels, after every prediction is on disk.
  const scores=await grade(protocol,inputs,await pinned(dataset,'simulated-labels.json',protocol.labelsSha256),records,methods);
  await exclusive(join(out,'scores.json'),{traceSha256:sha(await readFile(join(out,'traces.jsonl'))),scores});
  console.log(JSON.stringify({summaries:scores.summaries,decisions:scores.decisions,humanParticipants:0},null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
