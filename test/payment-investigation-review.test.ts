import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { evaluatePaymentInvestigation } from '../src/evaluate-payment-investigation.js';
import { freezePaymentReview, loadFrozenPaymentReview, paymentReviewPacket, validatePaymentReview } from '../src/payment-investigation-review.js';
import { paymentReviewCli } from '../src/payment-investigation-review-cli.js';

// Deliberately uniform dummy decisions. Nothing returned here is a human label.
async function mechanicalForm() {
  const packet = await paymentReviewPacket();
  return {...packet,reviewer:{pseudonym:'test-fixture',relationship:'external-declared',completedAt:new Date(Date.now()-60_000).toISOString(),
    usedModelAssistance:false,sawPriorResults:false},
    cases:packet.cases.map(row => ({...row,review:{acceptable:[{outcome:'contact-merchant',sources:[Object.keys(row.observations)[0]!]}],
      rationale:'Synthetic validation sentinel.',openQuestions:[] as string[]}}))};
}

test('the twelve reviewer inputs are bound by ID and evidence alternatives are explicitly checked',async()=>{
  const form = await mechanicalForm();
  await assert.rejects(validatePaymentReview(await paymentReviewPacket()),/PI-01: review is incomplete/);
  const alt = structuredClone(form.cases[0]!.review.acceptable[0]!);
  alt.sources=['delivery'];form.cases[0]!.review.acceptable.push(alt);
  assert.equal((await validatePaymentReview({...form,cases:[...form.cases].reverse()})).cases[0]!.review.acceptable.length,2);
  for (const change of [
    (f: typeof form) => f.cases.pop(),
    (f: typeof form) => {f.cases[1]=f.cases[0]!;},
    (f: typeof form) => {delete f.cases[0]!.observations.gateway;},
    (f: typeof form) => {f.cases[0]!.review.rationale=' ';},
    (f: typeof form) => {f.cases[0]!.review.acceptable[0]!.sources=['refund'];},
    (f: typeof form) => {f.cases[0]!.review.acceptable.push(f.cases[0]!.review.acceptable[0]!);},
    (f: typeof form) => {f.cases[0]!.review.acceptable[0]!.outcome='pay-again';},
    (f: typeof form) => {f.reviewer.completedAt='2020-02-31T12:00:00Z';},
  ]) {
    const copy=structuredClone(form);change(copy);await assert.rejects(validatePaymentReview(copy));
  }
});

test('a blind form works offline and only eligible complete declarations freeze to a new file',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'payment-review-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const html=join(dir,'form.html'), source=join(dir,'returned.json'), frozen=join(dir,'frozen.json');
  await paymentReviewCli(['prepare','--output',html]);
  const page=await readFile(html,'utf8');
  const embedded=JSON.parse(/<script id="data" type="application\/json">(.*?)<\/script>/.exec(page)![1]!);
  assert.deepEqual(embedded.packet,await paymentReviewPacket());
  assert.doesNotMatch(page,/fetch\(|XMLHttpRequest|WebSocket\(|__REVIEW_PACKET__/);
  new Script(page.match(/<script>\s*([\s\S]+?)<\/script>/)![1]!);
  const form=await mechanicalForm();
  for(const declaration of [{relationship:'author-declared'},{relationship:'simulation'},{usedModelAssistance:true},{sawPriorResults:true}]){
    await writeFile(source,JSON.stringify({...form,reviewer:{...form.reviewer,...declaration}}));
    await assert.rejects(paymentReviewCli(['freeze','--review',source,'--output',frozen]),/blinded human review/);
    await assert.rejects(readFile(frozen),{code:'ENOENT'});
  }
  await writeFile(source,JSON.stringify(form));
  await paymentReviewCli(['freeze','--review',source,'--output',frozen]);
  await assert.rejects(paymentReviewCli(['freeze','--review',source,'--output',frozen]),{code:'EEXIST'});
  const original=await readFile(frozen,'utf8');
  const edited=JSON.parse(original);
  edited.cases[3].review.rationale='edited';await writeFile(frozen,JSON.stringify(edited));
  await assert.rejects(loadFrozenPaymentReview(source,frozen),/differ/);
  await writeFile(frozen,original);await writeFile(source,JSON.stringify(form,null,2));
  await assert.rejects(loadFrozenPaymentReview(source,frozen),/differ/);
});

test('paired runner gates inference, retains failed attempts and withholds labels from each model turn',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'payment-pair-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const source=join(dir,'test-return.json'),frozen=join(dir,'test-freeze.json'),review={source,frozen};
  await writeFile(source,JSON.stringify(await paymentReviewPacket()));
  await writeFile(frozen,'{}');
  let calls=0;
  const request:typeof fetch=async(url,init)=>{
    calls++;
    if(String(url).endsWith('/version'))return Response.json({version:'mock-test'});
    if(String(url).endsWith('/tags'))return Response.json({models:[{name:'mock-test',digest:'a'.repeat(64),size:2_000_000}]});
    const body=JSON.parse(String(init?.body));const view=JSON.parse(body.messages[1].content);
    assert.doesNotMatch(body.messages[1].content,/test-fixture|PI-\d\d|Synthetic validation sentinel|acceptable|rationale|openQuestions/);
    assert.deepEqual(Object.keys(view).sort(),['availableTools','evidence','incident','remainingReads']);
    if(calls===3)return new Response('',{status:503});
    const decision=view.evidence.length?{action:'finish',outcome:'contact-merchant',citations:[view.evidence[0].id]}:{action:'read',tool:view.availableTools[0]};
    return Response.json({message:{content:JSON.stringify(decision)},prompt_eval_count:3,eval_count:2});
  };
  await assert.rejects(evaluatePaymentInvestigation({model:'mock-test',review,request}),/frozen/);assert.equal(calls,0);
  await writeFile(source,JSON.stringify(await mechanicalForm()));
  await writeFile(frozen,JSON.stringify(await freezePaymentReview(source)));
  const report=await evaluatePaymentInvestigation({model:'mock-test',review,request});
  assert.equal(report.dataset,'payment-investigation-review-v1');
  assert.equal(report.summary.cases,12);
  const model=report.comparison!;
  assert.deepEqual(model.cases.map(c=>c.id),report.cases.map(c=>c.id));
  assert.equal(model.summary.unfinished,1);
  assert.equal(model.paired!.both+model.paired!.rulesOnly+model.paired!.modelOnly+model.paired!.neither,12);
  assert.equal(report.review!.identityVerified,false);
  for(const [id,status] of [['PI-06','stale'],['PI-07','wrong-subject']]){
    const read=report.cases.find(c=>c.id===id)!.trace.events.find(e=>e.type==='read')!;
    assert.equal(read.evidence.status,status);assert.equal(read.evidence.data,undefined);
  }
});

test('simulated labels allow a paired rehearsal and cannot enter the human freeze path',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'payment-simulation-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const source=join(dir,'simulation.json'), form=await mechanicalForm();
  await writeFile(source,JSON.stringify(form));
  let chatCalls=0;
  const request:typeof fetch=async url=>{
    if(String(url).endsWith('/version'))return Response.json({version:'fixture'});
    if(String(url).endsWith('/tags'))return Response.json({models:[{name:'fixture',digest:'a'.repeat(64),size:2_000_000}]});
    chatCalls++;
    return new Response('',{status:503});
  };
  const options={model:'fixture',simulatedReview:source,request};
  await assert.rejects(evaluatePaymentInvestigation(options),/explicitly simulated/);
  await assert.rejects(evaluatePaymentInvestigation({...options,review:{source,frozen:source}}),/either/);
  assert.equal(chatCalls,0);
  form.reviewer.relationship='simulation';form.reviewer.usedModelAssistance=true;
  await writeFile(source,JSON.stringify(form));
  await assert.rejects(freezePaymentReview(source),/human review/);
  const modes:string[]=[];
  const report=await evaluatePaymentInvestigation({...options,capture:async e=>{modes.push((e as {evaluationMode:string}).evaluationMode);}});
  assert.equal(chatCalls,12);
  assert.deepEqual(modes,Array(25).fill('simulated-labels'));
  assert.equal(report.evaluationMode,'simulated-labels');
  assert.equal(report.review!.labelSource,'simulated-reference-labels');
  assert.equal(Object.hasOwn(report.review!,'frozenFileSha256'),false);
  assert.equal(report.comparison?.summary.unfinished,12);
});

test('independent PI reviewers can disagree on actions or citations and retain alternative paths without freezing an answer',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pi-review-agreement-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const a=await mechanicalForm(),b=structuredClone(a);
  const left=join(dir,'first.json'),right=join(dir,'second.json'),output=join(dir,'comparison.json');
  b.reviewer.pseudonym='second-fixture';
  b.cases[0]!.review.acceptable.push({outcome:'review-conflict',sources:[Object.keys(b.cases[0]!.observations)[0]!]});
  const alternative=Object.keys(b.cases[1]!.observations).find(k=>k!==b.cases[1]!.review.acceptable[0]!.sources[0]);
  assert.ok(alternative);b.cases[1]!.review.acceptable[0]!.sources=[alternative];
  b.cases[2]!.review.acceptable[0]!.outcome='review-conflict';
  b.cases.reverse();await Promise.all([writeFile(left,JSON.stringify(a)),writeFile(right,JSON.stringify(b))]);
  await assert.rejects(paymentReviewCli(['compare','--review',left,'--second',left,'--output',output]),/distinct/);
  await assert.rejects(paymentReviewCli(['compare','--simulated','--review',left,'--second',right,'--output',output]),/explicitly simulated/);
  await paymentReviewCli(['compare','--review',left,'--second',right,'--output',output]);
  const report=JSON.parse(await readFile(output,'utf8'));
  assert.deepEqual(report.adjudicationQueue,['PI-01','PI-02','PI-03']);
  assert.deepEqual(report.cases.slice(0,4).map((c:{category:string})=>c.category),
    ['overlapping-path-sets','shared-outcome-different-evidence','different-outcomes','identical-path-sets']);
  assert.equal(report.identicalPathSets,9);assert.equal(report.withSharedPath,10);assert.equal(report.frozen,false);
  await assert.rejects(freezePaymentReview(output));await assert.rejects(paymentReviewCli(['compare','--review',left,'--second',right,'--output',output]),/EEXIST/);
  a.reviewer.relationship='simulation';b.reviewer.relationship='simulation';
  await Promise.all([writeFile(left,JSON.stringify(a)),writeFile(right,JSON.stringify(b))]);
  await assert.rejects(paymentReviewCli(['compare','--review',left,'--second',right,'--output',join(dir,'formal.json')]),/human review/);
  const simulation=join(dir,'practice.json');
  await paymentReviewCli(['compare','--simulated','--review',left,'--second',right,'--output',simulation]);
  assert.equal(JSON.parse(await readFile(simulation,'utf8')).mode,'simulated-rehearsal');
});
