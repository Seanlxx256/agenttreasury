import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pilotPacket,summarizePilot,validatePilot} from '../src/payment-operator-pilot.js';
import {simulatedPilotSession} from '../src/payment-operator-pilot-cli.js';
import {paymentReviewPacket} from '../src/payment-investigation-review.js';
import {investigate,ruleInvestigator} from '../src/payment-investigation-protocol.js';

test('participant packets counterbalance cases and omit references, alternate advice and grades; simulation provides zero human participants',async()=>{
  const original=await paymentReviewPacket();
  const cases=await Promise.all(original.cases.map(async c=>({id:c.id,trace:await investigate({incident:c.incident,subject:c.id,revision:'v1'},
    async tool=>({status:'missing',subject:c.id,revision:'v1',sourceRef:'pilot:'+tool}),ruleInvestigator)})));
  const comparison={evaluationMode:'simulated-labels',datasetSha256:'test',cases,comparison:{cases}};
  const a=await pilotPacket(comparison,'A'),b=await pilotPacket(comparison,'B');
  for(const row of a.cases)assert.notEqual(row.arm,b.cases.find(r=>r.id===row.id)?.arm);
  assert.equal(new Set(a.cases.map(r=>r.id)).size,12);assert.equal(a.cases.filter(r=>r.arm==='rules').length,6);
  for(const row of a.cases)assert.deepEqual(Object.keys(row).sort(),['id','incident','arm','observations','tools','suggestion','recordedInferenceMs'].sort());
  const fake=simulatedPilotSession(a),valid=validatePilot(a,fake);
  assert.throws(()=>validatePilot(b,fake),/identity/);
  assert.throws(()=>validatePilot(a,{...fake,rows:[{...fake.rows[0]!,visibleMs:1200},...fake.rows.slice(1)]}),/Invalid event/);
  assert.throws(()=>summarizePilot([a,b],[valid,valid]),/distinct/);
  const report=summarizePilot([a,b],[valid,simulatedPilotSession(b)]);
  assert.equal(report.groups[0]!.participants,0);assert.equal(report.groups[1]!.participants,2);
  assert.equal(report.groups[1]!.arms[0]!.correct,null);
  const partial={...valid,completed:false,rows:valid.rows.slice(0,2)};assert.equal(validatePilot(a,partial).rows.length,2);
});
