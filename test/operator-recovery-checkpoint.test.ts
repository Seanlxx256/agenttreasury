import assert from 'node:assert/strict';
import {test} from 'node:test';
import {evidenceDigest} from '../src/gateway-balance-evidence.js';
import {captureIdentityCheckpoint,reconcileRestoredIdentities} from '../src/operator-recovery-checkpoint.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('pinned recovery compares authority, prevents stale or cross-deployment application and never increases restored privileges',async t=>{
  const db=await operatorTestDatabase(),{pool}=db;
  t.after(()=>db.close());
  await manageWorkItemOperator(pool,['create-org','recovery']);
  for(const id of ['locked','rotated','narrowed','retained','missing','reduced','expiry'])
    await manageWorkItemOperator(pool,['create',id,'operations','read,open','recovery']);
  await manageWorkItemOperator(pool,['revoke','locked']);
  const old=await captureIdentityCheckpoint(pool);
  const authority=structuredClone(old);
  authority.principals=authority.principals.filter(p=>p.id!=='missing');
  for(const p of authority.principals){
    if(p.id==='rotated')p.credentialFingerprint='e'.repeat(64);
    if(p.id==='narrowed')p.permissions=['read'];
    if(p.id==='reduced')p.permissions.push('follow-up');
    if(p.id==='expiry')p.expiresAt='2027-01-01T00:00:00.000Z';
  }
  const existing=authority.principals.find(p=>p.id==='retained')!;
  authority.principals.push({...existing,id:'zz-new'});
  const at=old.capturedAt,pin=evidenceDigest(authority);
  const testApply=(packet=authority,expected=pin,from=at,apply=false)=>reconcileRestoredIdentities(pool,packet,expected,from,apply);
  await assert.rejects(testApply(authority,'1'.repeat(64)),/PIN_MISMATCH/);
  await assert.rejects(testApply(authority,pin,'9999-01-01T00:00:00.000Z'),/TOO_OLD/);
  const foreign={...authority,deployment:'10000000-0000-4000-a000-000000000001'};
  await assert.rejects(testApply(foreign,evidenceDigest(foreign)),/DEPLOYMENT_MISMATCH/);
  const future={...authority,capturedAt:'9999-01-01T00:00:00.000Z'};
  await assert.rejects(testApply(future,evidenceDigest(future)),/IN_FUTURE/);
  const preview=await testApply();
  assert.deepEqual(preview.disable.map(p=>p.reason),['restored-lifetime-exceeds-reference','missing-from-authoritative-directory','restored-grants-exceed-reference','credential-rotated']);
  assert.equal(preview.alreadyDisabled,1);assert.deepEqual(preview.referenceOnly,['zz-new']);assert.equal(preview.unchanged,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM work_item_operators WHERE revoked_at IS NOT NULL')).rows[0].n,1);
  const applied=await testApply(authority,pin,at,true);
  assert.deepEqual(applied.disable,preview.disable);assert.equal((await testApply(authority,pin,at,true)).repeated,true);
  const {rows}=await pool.query('SELECT database_actor, newly_disabled FROM operator_recovery_applications');
  assert.equal(rows.length,1);assert.equal(rows[0].database_actor,'postgres');assert.equal(rows[0].newly_disabled.length,4);
  const oldPack={...old,capturedAt:new Date(Date.parse(at)-1000).toISOString()};
  await assert.rejects(testApply(oldPack,evidenceDigest(oldPack),oldPack.capturedAt,true),/ROLLBACK/);
  await manageWorkItemOperator(pool,['create','new-on-target','operations','read','recovery']);
  await assert.rejects(testApply(authority,pin,at,true),/TARGET_CHANGED/);
  const users=(await pool.query("SELECT operator_id FROM work_item_operators WHERE revoked_at IS NULL ORDER BY operator_id")).rows.map(r=>r.operator_id);
  assert.deepEqual(users,['new-on-target','reduced','retained']);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,0);
});
