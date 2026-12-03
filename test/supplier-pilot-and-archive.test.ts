import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,mkdir,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {evidenceDigest} from '../src/gateway-balance-evidence.js';

const script=(name:string)=>new URL('../../scripts/'+name,import.meta.url).href;
test('an independently pinned run inventory rejects wrong pins, extra files, content changes and links',async t=>{
  const {sealEvidence,verifyEvidence}=await import(script('audit-run-evidence.mjs'));
  const dir=await mkdtemp(join(tmpdir(),'fee-evidence-inventory-')),scope=join(dir,'scope'),seal=join(dir,'seal.json');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(scope);await writeFile(join(scope,'a.txt'),'original');await mkdir(join(scope,'nested'));await writeFile(join(scope,'nested','b.txt'),'record');
  await assert.rejects(sealEvidence(scope,join(scope,'inside.json')),/outside/);
  const {manifestSha256}=await sealEvidence(scope,seal);
  assert.equal((await verifyEvidence(scope,seal,manifestSha256)).count,2);
  await assert.rejects(verifyEvidence(scope,seal,'a'.repeat(64)),/pin/);
  await writeFile(join(scope,'a.txt'),'changed!');
  await assert.rejects(verifyEvidence(scope,seal,manifestSha256),/differs/);
  await writeFile(join(scope,'a.txt'),'original');await writeFile(join(scope,'extra.txt'),'extra');
  await assert.rejects(verifyEvidence(scope,seal,manifestSha256),/inventory/);
  await rm(join(scope,'extra.txt'));await symlink(seal,join(scope,'indirect'));
  await assert.rejects(verifyEvidence(scope,seal,manifestSha256),/non-file/);
  assert.equal(JSON.parse(await readFile(seal,'utf8')).files[1].path,'nested/b.txt');
});

test('supplier study distinguishes amended, partial and unscored decisions and binds an independent review to the original',async()=>{
  const {freezeSupplierReview,analyzeSupplierPilot}=await import(script('supplier-operator-pilot.mjs'));
  // Unit fixtures exercise a completed form in memory. They are not participant or study results.
  const subjects=Array.from({length:12},(_,i)=>({id:'case-'+i,clauses:[{id:'p1',text:'fee schedule'}],dispute:'request dispute '+i}));
  const sourceDigest=evidenceDigest(subjects);
  const rows=subjects.map(c=>({id:c.id,tools:['p1'],suggestion:{outcome:'execution-meter',citations:['p1']}}));
  const c={sourceDigest,packets:{A:{packetDigest:'example',cases:rows}},assignments:{A:Object.fromEntries(subjects.map(s=>[s.id,'rules']))}};
  const fixture={format:'supplier-fee-human-review-v1',reviewer:'fixture-only',sourceDigest,independentlyReviewed:true,sawPrototypeAnswers:false,
    cases:subjects.map(x=>({...x,accepted:[{paragraph:'p1',document:'usage-quantity'}],reason:'Sample reason for a unit test.'}))};
  const frozen=freezeSupplierReview(c,fixture);
  const session={protocol:'supplier-fee-operator-pilot-v1',cohort:'A',packetDigest:'example',participant:'rehearsal',provenance:'automated-simulation',consent:true,
    completed:false,rows:[{id:subjects[0]!.id,reads:['p1'],supports:['p1'],choice:'usage-quantity',skipped:false,escalated:true,changed:1,wallMs:700,visibleMs:600}]};
  assert.equal(analyzeSupplierPilot(c,[session],null,null).rows[0].correct,null);
  for(const invalid of [undefined,null,1234,['team']]){
    assert.throws(()=>freezeSupplierReview(c,{...fixture,reviewer:invalid}),/independent/);
    assert.throws(()=>analyzeSupplierPilot(c,[{...session,participant:invalid}],null,null),/participant session/);
  }
  assert.throws(()=>analyzeSupplierPilot(c,[{...session,cohort:'unassigned'}],null,null),/participant session/);
  const result=analyzeSupplierPilot(c,[session],fixture,frozen);
  assert.equal(result.rows[0].correct,true);assert.equal(result.rows[0].changedFromDraft,true);assert.equal(result.groups[0].participants,0);
  assert.throws(()=>analyzeSupplierPilot(c,[{...session,participant:fixture.reviewer}],fixture,frozen),/reviewer cannot/);
  assert.throws(()=>analyzeSupplierPilot(c,[session],fixture,{...frozen,labelsSha256:'altered'}),/do not match/);
  assert.throws(()=>freezeSupplierReview(c,{...fixture,sawPrototypeAnswers:true}),/independent/);
  assert.throws(()=>freezeSupplierReview(c,{...fixture,reviewMode:'practice',reviewStatus:'complete'}),/independent/);
  assert.throws(()=>freezeSupplierReview(c,{...fixture,reviewMode:'independent',reviewStatus:'draft'}),/independent/);
  assert.deepEqual(freezeSupplierReview(c,{...fixture,reviewMode:'independent',reviewStatus:'complete'}).cases,frozen.cases);
});
