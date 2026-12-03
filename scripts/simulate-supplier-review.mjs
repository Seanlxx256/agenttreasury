// Mechanical trial rehearsal. The decision function sees exactly one blinded packet.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {selectClauseExtendedLexical} from '../dist/src/contract-evidence-planners.js';
import {analyzeSupplierPilot,freezeSupplierReview,prepareSupplierPilot} from './supplier-operator-pilot.mjs';

const {values}=parseArgs({options:{comparison:{type:'string'},output:{type:'string'}}});
assert.ok(values.output&&values.comparison,'Supply --comparison NEUTRAL_RUN and --output NEW_DIRECTORY');
const out=resolve(values.output);await mkdir(out,{recursive:false});
const write=(name,value)=>writeFile(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const forms=join(out,'forms');await prepareSupplierPilot(resolve(values.comparison),forms);
const read=async f=>JSON.parse(await readFile(f,'utf8'));
async function simulate(packet){
  const rows=[];
  for(const item of packet.cases){
    const start=performance.now();
    const clauses=Object.values(item.observations).map(o=>({id:o.paragraph,text:o.text}));
    const selection=item.suggestion
      ? {question:item.suggestion.outcome,clauseId:item.suggestion.citations[0]}
      : (await selectClauseExtendedLexical({clauses,statements:[{id:'dispute',text:item.dispute}]},new AbortController().signal)).selection;
    const valid=packet.outcomes.includes(selection.question)&&item.tools.includes(selection.clauseId);
    const elapsed=Math.round(performance.now()-start);
    rows.push({id:item.id,reads:[...item.tools],supports:valid?[selection.clauseId]:[],choice:valid?selection.question:null,
      changed:0,escalated:!valid||selection.question==='clarify-contract',skipped:!valid,wallMs:elapsed,visibleMs:elapsed});
  }
  return {protocol:packet.protocol,packetDigest:packet.packetDigest,cohort:packet.cohort,participant:'simulation-'+packet.cohort,
    provenance:'automated-simulation',consent:true,completed:rows.length===12,rows};
}
const coordinator=await read(join(forms,'coordinator.json')),sessions=[];
for(const cohort of ['A','B','C']){
  const session=await simulate(coordinator.packets[cohort]);sessions.push(session);await write('simulation-'+cohort+'.json',session);
}
const ungraded=analyzeSupplierPilot(coordinator,sessions,null,null);
assert.equal(ungraded.groups[0].participants,0);assert.equal(ungraded.groups[1].completed,3);
const raw=await read(new URL('../benchmarks/supplier-source-routing-v1/cases.json',import.meta.url));
const visible=await read(join(forms,'blank-independent-review.json'));
const labels=visible.cases.map(c=>{
  const authored=raw.cases.find(v=>v.id===c.id);
  const governing=authored.clauses.find(p=>p.id===authored.expectedClause).text;
  const corresponding=c.clauses.filter(p=>p.text===governing);assert.equal(corresponding.length,1);
  return {id:c.id,accepted:[{paragraph:corresponding[0].id,document:authored.expected}]};
});
const review={format:'supplier-fee-simulated-labels-v1',reviewMode:'automated-simulation',humanReviewers:0,
  source:'Existing project-author reference mapped to the identical neutral paragraph text. No independent review.',sourceDigest:coordinator.sourceDigest,
  labelSha256:evidenceDigest(labels),cases:labels};
await write('simulated-reference.json',review);assert.throws(()=>freezeSupplierReview(coordinator,review));
const rows=ungraded.rows.map(r=>({id:r.id,cohort:r.cohort,arm:r.arm,selected:r.choice,citations:r.supports,escalated:r.escalated,
  correct:labels.find(c=>c.id===r.id).accepted.some(p=>r.choice===p.document&&r.supports.length===1&&r.supports[0]===p.paragraph)}));
const arms=Object.fromEntries(['unassisted','rules','agent'].map(arm=>{
  const sample=rows.filter(r=>r.arm===arm);assert.equal(sample.length,12);
  return [arm,{cases:sample.length,correct:sample.filter(r=>r.correct).length,escalated:sample.filter(r=>r.escalated).length}];
}));
const report={mode:'simulated-operator-rehearsal',humanParticipants:0,simulatedSessions:3,humanTimeSaved:null,independentReference:null,
  sourceSha256:coordinator.sourceDigest,traceSha256:coordinator.traceSha256,simulatedLabelsSha256:review.labelSha256,
  behavior:'Without a suggestion the script runs the lexical rule. With a suggestion it copies a valid proposed paragraph/document pair. This measures a mechanical handoff and cannot estimate human benefit.',
  arms,rows};
await write('simulation-only.json',report);console.log(JSON.stringify({arms,humanParticipants:0,simulatedSessions:3},null,2));
