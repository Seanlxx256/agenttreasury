import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { createInvestigationCheckpoint, resumeInvestigationCheckpoint } from '../src/gateway-investigation-checkpoints.js';
import { openWorkItem } from '../src/gateway-work-items.js';
import { migrate } from '../src/migrate.js';
import { seedGateway } from '../src/seed.js';

test('payment work item handoff preserves evidence, enforces ownership and never alters financial records', { timeout: 60_000 }, async (t) => {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const directory = await mkdtemp(join(tmpdir(), 'ag-work-items-')), password = randomUUID();
  const postgres = new EmbeddedPostgres({ databaseDir: join(directory, 'db'), port: address.port, password,
    persistent: true, postgresFlags: ['-h', '127.0.0.1', '-k', directory], onLog: () => {}, onError: () => {} });
  const pool = new Pool({ host: '127.0.0.1', port: address.port, password, user: 'postgres', database: 'postgres' });
  const ops = randomBytes(32).toString('hex'), finance = randomBytes(32).toString('hex');
  const app = buildApp(pool,false,undefined,finance,false,ops);
  let started = false;
  t.after(async () => { await app.close(); await pool.end(); if (started) await postgres.stop(); await rm(directory,{recursive:true,force:true}); });
  await postgres.initialise(); await postgres.start(); started = true; await migrate(pool);
  const payer = `0x${'1'.repeat(40)}`, payee = `0x${'2'.repeat(40)}`;
  const seed = await seedGateway(pool,{ origin:'https://merchant.example',payer,recipient:payee });
  async function purchase(status: 'pending' | 'conflict') {
    const id = randomUUID();
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,
      task_id,budget_day,budget_status,retrieval_token) VALUES($1,$2,$3,$4,$5,1000,$6,current_date,'reserved','SECRET_RETRIEVAL')`,
    [id,`https://merchant.example/trace/${id}`,`0x${randomBytes(32).toString('hex')}`,payer,payee,seed.taskId]);
    await pool.query(`INSERT INTO gateway_payment_observations(request_id,source,evidence) VALUES($1,'worker',$2)`,
      [id,JSON.stringify({ status,id:randomUUID() })]);
    const checkpoint = await createInvestigationCheckpoint(pool,id,'operations');
    const run = await resumeInvestigationCheckpoint(pool,id,checkpoint,'operations');
    return { id, runId:run.runId };
  }
  const ready = await purchase('pending'), conflict = await purchase('conflict'), stale = await purchase('pending');
  const queue = '/finance/operations/payment-work-items';
  const open = (record: typeof ready) => `/finance/gateway-purchases/${record.id}/investigation/${record.runId}/work-items`;
  const call = (url: string, token?: string, payload?: object) => app.inject({
    url, method: payload ? 'POST' : 'GET', headers: token ? {authorization:`Bearer ${token}`} : {}, payload,
  });
  const request = { incident:'payment-timeout' };
  async function money() {
    return Promise.all(['gateway_demo_purchases','research_tasks','daily_spend','gateway_payment_observations','gateway_payment_journal',
      'gateway_payment_refunds','gateway_refund_requests','gateway_signatures'].map(async (table) =>
      (await pool.query(`SELECT to_jsonb(t) FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  }
  const before = await money();
  assert.equal((await call(queue)).statusCode,401);
  assert.equal((await call(queue,seed.token)).statusCode,401);
  assert.equal((await call(open({...ready,id:conflict.id}),ops,request)).statusCode,404);
  const pair = await Promise.all([call(open(ready),ops,request),call(open(ready),ops,request)]);
  assert.deepEqual(pair.map((r)=>r.statusCode).sort(),[200,201]);
  const { id } = pair[0]!.json(); assert.equal(id,pair[1]!.json().id);
  const detail = await call(queue+'/'+id,ops);
  assert.equal(detail.headers['cache-control'],'no-store');
  assert.equal(detail.json().trace.acceptedRecommendation.outcome,'wait-for-payment');
  assert.equal(detail.json().events.length,1);
  const createConflict = await call(open(conflict),ops,request);
  const gapId = createConflict.json().id;
  assert.equal(createConflict.statusCode,201,createConflict.body);
  assert.equal((await call(queue+'/'+gapId,ops)).json().trace.acceptedRecommendation.outcome,'review-missing-evidence');
  const blocked = await openWorkItem(pool,conflict.id,conflict.runId,'missing-delivery','operations',{
    name:'fixture',policy:async(view)=>({decision:view.evidence.length
      ? {action:'finish',outcome:'review-failed-payment',citations:[view.evidence[0]!.id]} : {action:'read',tool:'gateway'}}),
  });
  const blockedDetail = (await call(queue+'/'+blocked.id,ops)).json();
  assert.equal(blockedDetail.trace.stop,'unsupported-recommendation');
  assert.equal(blockedDetail.trace.acceptedRecommendation,null);
  assert.equal(blockedDetail.trace.events.at(-2).decision.outcome,'review-failed-payment');
  assert.equal((await call(queue+'/'+id+'/investigation',ops)).json().runId,ready.runId);
  assert.ok(!detail.body.includes('SECRET_RETRIEVAL'));
  const transition = (item: string, actor: string, action: string, expectedVersion: number, extra = {}) =>
    call(queue+'/'+item+'/transitions',actor,{action,expectedVersion,note:'Review saved evidence.',...extra});
  assert.equal((await transition(gapId,ops,'accept',1)).json().code,'WORK_ITEM_REQUIRES_FOLLOW_UP');
  assert.equal((await transition(blocked.id,ops,'accept',1)).json().code,'WORK_ITEM_REQUIRES_FOLLOW_UP');
  assert.equal((await transition(blocked.id,ops,'follow-up',1)).json().status,'open');
  const race = await Promise.all([transition(id,ops,'assign',1,{owner:'finance'}),transition(id,ops,'assign',1,{owner:'finance'})]);
  assert.deepEqual(race.map((r)=>r.statusCode).sort(),[200,403]);
  assert.equal((await transition(id,ops,'accept',2)).statusCode,403);
  assert.equal((await transition(id,finance,'escalate',2)).json().status,'escalated');
  assert.equal((await transition(id,finance,'accept',3)).json().status,'reviewed');
  const reviewed = (await call(queue+'?status=reviewed',ops)).json();
  assert.deepEqual(reviewed.items.map((item:{id:string})=>item.id),[id]);
  assert.equal((await call(queue+'/'+id,finance)).json().events.length,4);
  assert.deepEqual(await money(),before);
  const staleId = (await call(open(stale),ops,request)).json().id;
  await pool.query(`INSERT INTO gateway_payment_observations(request_id,source,evidence)
    VALUES($1,'worker','{"status":"unavailable"}')`,[stale.id]);
  assert.equal((await call(queue+'/'+staleId,ops)).json().freshness.status,'changed');
  assert.equal((await transition(staleId,ops,'accept',1)).json().code,'WORK_ITEM_EVIDENCE_NOT_CURRENT');
  assert.equal((await transition(staleId,ops,'escalate',1)).json().status,'escalated');
});
