import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { createInvestigationCheckpoint, resumeInvestigationCheckpoint } from '../src/gateway-investigation-checkpoints.js';
import { openWorkItem } from '../src/gateway-work-items.js';
import { runGatewayInvestigation } from '../src/gateway-investigation-run.js';
import { manageWorkItemOperator } from '../src/work-item-operator-cli.js';
import { tokenDigest } from '../src/payments.js';
import { ruleInvestigator } from '../src/payment-investigation-protocol.js';
import { shadowWorkItem } from '../src/work-item-shadow.js';
import { withModelAdmission } from '../src/operator-model-admission.js';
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
  await postgres.initialise(); await postgres.start(); started = true;
  // Upgrade a populated pre-organization database, including a taskless purchase.
  const db = new URL('../../db/', import.meta.url);
  await pool.query('CREATE TABLE schema_migrations(version integer PRIMARY KEY)');
  for (const file of (await readdir(db)).filter(file => /^\d{3}_.*\.sql$/.test(file) && Number(file.slice(0,3)) <= 44).sort()) {
    await pool.query(await readFile(new URL(file,db),'utf8'));
    await pool.query('INSERT INTO schema_migrations VALUES($1)',[Number(file.slice(0,3))]);
  }
  const oldToken = 'wop_' + randomBytes(32).toString('base64url'), oldPurchase = randomUUID();
  await pool.query("INSERT INTO work_item_operators(operator_id,role,permissions,token_digest) VALUES('original','operations','{read}',$1)",[tokenDigest(oldToken)]);
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units)
    VALUES($1,'https://merchant.example/trace',$2,$3,$4,1000)`,
    [oldPurchase,'0x'+randomBytes(32).toString('hex'),'0x'+'1'.repeat(40),'0x'+'2'.repeat(40)]);
  const historicReport = await runGatewayInvestigation(pool,oldPurchase);
  const {rows:[oldRun]} = await pool.query("INSERT INTO gateway_investigation_runs(request_id,actor,report) VALUES($1,'operations',$2) RETURNING id",
    [oldPurchase,historicReport]);
  const {rows:[oldItem]} = await pool.query(`INSERT INTO gateway_investigation_work_items(run_id,incident,planner,trace)
    VALUES($1,'missing-delivery','rules',$2) RETURNING id`,[oldRun.id,{input:{revision:historicReport.snapshot.fingerprint}}]);
  await migrate(pool); await migrate(pool);
  const payer = `0x${'1'.repeat(40)}`, payee = `0x${'2'.repeat(40)}`;
  const seed = await seedGateway(pool,{ origin:'https://merchant.example',payer,recipient:payee });
  async function purchase(status: 'pending' | 'conflict', taskId = seed.taskId) {
    const id = randomUUID();
    await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,
      task_id,budget_day,budget_status,retrieval_token) VALUES($1,$2,$3,$4,$5,1000,$6,current_date,'reserved','SECRET_RETRIEVAL')`,
    [id,`https://merchant.example/trace/${id}`,`0x${randomBytes(32).toString('hex')}`,payer,payee,taskId]);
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
  await t.test('migration keeps historical evidence and its operator in the legacy organization', async () => {
    assert.equal((await call('/finance/session',oldToken)).json().organizationId,'legacy');
    assert.equal((await call(queue+'/'+oldItem.id,oldToken)).statusCode,200);
    assert.equal((await call(queue+'/'+oldItem.id+'/investigation',oldToken)).json().requestId,oldPurchase);
  });
  async function money() {
    return Promise.all(['gateway_demo_purchases','research_tasks','daily_spend','gateway_payment_observations','gateway_payment_journal',
      'gateway_payment_refunds','gateway_refund_requests','gateway_signatures'].map(async (table) =>
      (await pool.query(`SELECT to_jsonb(t) FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  }
  const before = await money();
  const walletCase = await call(open(ready),finance,{incident:'balance-discrepancy'});
  assert.equal(walletCase.statusCode,201,walletCase.body);
  const walletId = walletCase.json().id;
  assert.equal((await call(queue+'/'+walletId,finance)).json().trace.acceptedRecommendation.outcome,'review-missing-evidence');
  assert.equal((await call(queue+'/'+walletId,ops)).statusCode,404);
  assert.equal((await call(open(ready),ops,{incident:'balance-discrepancy'})).statusCode,403);
  assert.ok(!(await call(queue,ops)).json().items.some((i:{id:string})=>i.id===walletId));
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
  await t.test('shadow comparisons are fenced from the canonical trace, replays and shared model capacity',async()=>{
    const staff={role:'operations',operatorId:null,organizationId:'legacy',permissions:['read','open']} as const;
    let notify!:()=>void,release!:()=>void;
    const started=new Promise<void>(resolve=>{notify=resolve;}),gate=new Promise<void>(resolve=>{release=resolve;});
    const running=shadowWorkItem(pool,staff,id,'shadow-A','fixture',async(view,signal)=>{notify();await gate;return ruleInvestigator(view,signal);});
    await started;
    const duplicate=await shadowWorkItem(pool,staff,id,'shadow-A','fixture',ruleInvestigator);
    assert.equal(duplicate.run.status,'running');assert.equal(duplicate.created,false);
    let notifySlot!:()=>void;
    const slotStarted=new Promise<void>(resolve=>{notifySlot=resolve;});
    const second=withModelAdmission(pool,staff,'other-local-job',undefined,async()=>{notifySlot();await gate;});
    await slotStarted;
    try {
      await assert.rejects(withModelAdmission(pool,staff,'third-local-job',undefined,async()=>{}),{code:'MODEL_ADMISSION_LIMIT'});
      await assert.rejects(withModelAdmission(pool,staff,'other-local-job',undefined,async()=>{}),{code:'MODEL_ATTEMPT_IN_PROGRESS'});
      await assert.rejects(shadowWorkItem(pool,staff,id,'after-overload','fixture',ruleInvestigator),{code:'MODEL_ADMISSION_LIMIT'});
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM operator_advisory_runs WHERE attempt='after-overload'")).rows[0].n,0);
    } finally {release();}
    const [shadow]=await Promise.all([running,second]);
    assert.equal(shadow.run.result.agrees,true);
    assert.deepEqual(shadow.run.result.rules.input,shadow.run.result.candidate.input);
    assert.deepEqual((await call(queue+'/'+id,ops)).json().trace,detail.json().trace);
    assert.equal((await call(queue+'/'+id,ops)).json().version,detail.json().version);
    assert.equal((await call(queue+'/'+id+'/shadows',ops)).json().items.length,1);
    assert.equal((await shadowWorkItem(pool,staff,id,'shadow-A','fixture',ruleInvestigator)).run.id,shadow.run.id);
    const retried=await shadowWorkItem(pool,staff,id,'after-overload','fixture',ruleInvestigator);
    assert.equal(retried.run.status,'completed');assert.equal(retried.run.generation,1);
    const controller=new AbortController();controller.abort();
    const cancelled=await shadowWorkItem(pool,staff,id,'shadow-B','fixture',ruleInvestigator,controller.signal);
    assert.equal(cancelled.run.status,'cancelled');
    await assert.rejects(shadowWorkItem(pool,{...staff,organizationId:'another'},id,'shadow-A','fixture',ruleInvestigator),{code:'WORK_ITEM_NOT_FOUND'});
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM operator_model_admissions WHERE finished_at IS NULL')).rows[0].n,0);
    const disconnect=new AbortController();let began!:()=>void,unblock!:()=>void;
    const ready=new Promise<void>(r=>{began=r;}),hold=new Promise<void>(r=>{unblock=r;});
    const uncooperative=withModelAdmission(pool,staff,'ignores-abort',disconnect.signal,async()=>{began();await hold;});
    await ready;const at=performance.now();disconnect.abort();
    try{await assert.rejects(uncooperative,{code:'MODEL_REQUEST_CANCELLED'});assert.ok(performance.now()-at<5000);
      await assert.rejects(withModelAdmission(pool,staff,'ignores-abort',undefined,async()=>{}),{code:'MODEL_ATTEMPT_IN_PROGRESS'});
    }finally{unblock();}
    const health=await call('/finance/operations/triage/model-activity',ops);
    assert.equal(health.statusCode,200);assert.equal(health.json().totals.active,1);
  });
  const createConflict = await call(open(conflict),ops,request);
  const gapId = createConflict.json().id;
  assert.equal(createConflict.statusCode,201,createConflict.body);
  assert.equal((await call(queue+'/'+gapId,ops)).json().trace.acceptedRecommendation.outcome,'review-missing-evidence');
  const blocked = await openWorkItem(pool,conflict.id,conflict.runId,'missing-delivery',{role:'operations', operatorId:null, organizationId:'legacy', permissions:['open']},{
    name:'fixture',fallbackToRules:true,policy:async(view)=>({decision:view.evidence.length
      ? {action:'finish',outcome:'review-failed-payment',citations:[view.evidence[0]!.id]} : {action:'read',tool:'gateway'}}),
  });
  const blockedDetail = (await call(queue+'/'+blocked.id,ops)).json();
  assert.equal(blockedDetail.trace.stop,'unsupported-recommendation');
  assert.equal(blockedDetail.trace.acceptedRecommendation,null);
  assert.equal(blockedDetail.trace.events.at(-2).decision.outcome,'review-failed-payment');
  const fallback=await openWorkItem(pool,ready.id,ready.runId,'missing-delivery',{role:'operations',operatorId:null,organizationId:'legacy',permissions:['open']},{
    name:'offline-fixture',fallbackToRules:true,policy:async()=>{throw new Error('Unreachable test model');}
  });
  const degraded=(await call(queue+'/'+fallback.id,ops)).json();
  assert.equal(degraded.planner,'rules');assert.equal(degraded.model,null);assert.equal(degraded.trace.stop,'finished');
  assert.equal(degraded.modelFailure.model,'offline-fixture');assert.equal(degraded.modelFailure.trace.stop,'policy-unavailable');
  assert.deepEqual(degraded.trace.input,degraded.modelFailure.trace.input);
  await assert.rejects(pool.query('UPDATE gateway_investigation_work_items SET model_failure=NULL WHERE id=$1',[fallback.id]),{code:'23514'});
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

  await t.test('personal grants, queue ownership and event attribution survive rotation and revocation', async () => {
    const item = await purchase('pending');
    const initialMoney = await money();
    const analyst = (await manageWorkItemOperator(pool,['create','lee','operations','read,open,follow-up,escalate,accept']))!;
    const auditor = (await manageWorkItemOperator(pool,['create','sam','finance','read']))!;
    await assert.rejects(manageWorkItemOperator(pool,['create','sam','finance','read,accept']), /already in use/);
    await assert.rejects(manageWorkItemOperator(pool,['permissions','sam','read,refund']), /choose permissions/);
    assert.deepEqual((await call('/finance/session', auditor)).json(),{ operatorId:'sam',role:'finance',organizationId:'legacy',workItemPermissions:['read'] });
    assert.equal((await call('/finance/payment-intents', auditor)).statusCode, 401);
    assert.equal((await call('/finance/payment-intents/'+item.id+'/refund-decision',auditor,{decision:'APPROVED'})).statusCode,401);
    assert.equal((await call(open(item),auditor,request)).statusCode,403);
    const created = await call(open(item),analyst,request);
    assert.equal(created.statusCode,201,created.body);
    const itemId = created.json().id;
    assert.equal((await call(queue+'/'+itemId+'/investigation',auditor)).json().runId,item.runId);
    assert.equal((await transition(itemId,analyst,'assign',1,{owner:'finance'})).statusCode,403);
    assert.equal((await transition(itemId,auditor,'accept',1)).statusCode,403);
    assert.equal((await transition(itemId,analyst,'follow-up',1,{operatorId:'sam'})).statusCode,400);
    assert.equal((await transition(itemId,analyst,'follow-up',1)).statusCode,200);
    assert.equal((await transition(itemId,analyst,'escalate',2)).statusCode,200);
    assert.equal((await transition(itemId,analyst,'accept',3)).json().code,'WORK_ITEM_FINANCE_OWNED');
    await manageWorkItemOperator(pool,['permissions','sam','read,accept']);
    const rotated = (await manageWorkItemOperator(pool,['rotate','sam']))!;
    assert.equal((await call(queue,auditor)).statusCode,401);
    assert.equal((await transition(itemId,rotated,'accept',3)).statusCode,200);
    await manageWorkItemOperator(pool,['revoke','sam']);
    assert.equal((await call(queue,rotated)).statusCode,401);
    await assert.rejects(manageWorkItemOperator(pool,['rotate','sam']),/No eligible operator/);
    const saved = await call(queue+'/'+itemId,analyst);
    assert.deepEqual(saved.json().events.map((e: {operatorId:string;action:string})=>[e.operatorId,e.action]),
      [['sam','accepted'],['lee','escalated'],['lee','follow-up'],['lee','opened']]);
    assert.ok(!saved.body.includes(analyst) && !saved.body.includes(rotated));
    assert.equal((await call(queue+'/'+id,ops)).json().events[0].operatorId,null);
    assert.deepEqual(await money(),initialMoney);
  });

  await t.test('revoking a credential or reducing its grants during planning prevents the pending write', async () => {
    const record = await purchase('pending');
    for (const change of ['revoke','permissions'] as const) {
      const operatorId = 'during-' + change;
      const token = (await manageWorkItemOperator(pool,['create',operatorId,'operations','read,open']))!;
      const actor = { role:'operations',operatorId,organizationId:'legacy',permissions:['read','open'],digest:tokenDigest(token) } as const;
      let changed = false;
      const create = openWorkItem(pool, record.id, record.runId, 'payment-timeout', actor, {
        name: 'in-flight-test', policy: async (view, signal) => {
          if (!changed) {
            await manageWorkItemOperator(pool, change === 'revoke' ? [change,operatorId] : [change,operatorId,'read']);
            changed = true;
          }
          return ruleInvestigator(view,signal);
        },
      });
      await assert.rejects(create, {code: change === 'revoke' ? 'UNAUTHORIZED' : 'WORK_ITEM_PERMISSION_REQUIRED'});
      assert.equal(changed,true);
      assert.equal((await pool.query('SELECT 1 FROM gateway_investigation_work_items WHERE run_id=$1',[record.runId])).rowCount,0);
    }
  });

  await t.test('named-write mode keeps shared reads and requires a personal credential for every change', async () => {
    const previous = process.env.WORK_ITEM_REQUIRE_NAMED_WRITES;
    process.env.WORK_ITEM_REQUIRE_NAMED_WRITES = 'true';
    let strictApp;
    try { strictApp = buildApp(pool,false,undefined,finance,false,ops); }
    finally {
      if (previous === undefined) delete process.env.WORK_ITEM_REQUIRE_NAMED_WRITES;
      else process.env.WORK_ITEM_REQUIRE_NAMED_WRITES = previous;
    }
    try {
      const token = (await manageWorkItemOperator(pool,['create','intake','operations','read,open']))!;
      const url = open(await purchase('pending'));
      for (const shared of [finance,ops]) {
        const headers = {authorization:'Bearer '+shared};
        assert.equal((await strictApp.inject({url:queue,headers})).statusCode,200);
        assert.deepEqual((await strictApp.inject({url:'/finance/session',headers})).json().workItemPermissions,['read']);
        assert.equal((await strictApp.inject({method:'POST',url,headers,payload:request})).statusCode,403);
        assert.equal((await strictApp.inject({method:'POST',url:queue+'/'+gapId+'/transitions',headers,
          payload:{action:'follow-up',expectedVersion:1,note:'Test note'}})).statusCode,403);
      }
      assert.equal((await strictApp.inject({method:'POST',url,headers:{authorization:'Bearer '+token},payload:request})).statusCode,201);
    } finally { await strictApp.close(); }
  });

  await t.test('the administrator CLI issues a usable personal token once and rotates and revokes it', async () => {
    const cli = fileURLToPath(new URL('../src/work-item-operator-cli.js', import.meta.url));
    const env = { ...process.env, DATABASE_URL: `postgres://postgres:${password}@127.0.0.1:${address.port}/postgres` };
    const invoke = (...args: string[]) => promisify(execFile)(process.execPath,[cli,...args],{env});
    const issued = await invoke('create','cli-reviewer','operations','read');
    assert.match(issued.stdout,/^wop_[A-Za-z0-9_-]{43}\n$/);
    const token = issued.stdout.trim();
    const stored = await pool.query('SELECT token_digest FROM work_item_operators WHERE operator_id=$1',['cli-reviewer']);
    assert.deepEqual(stored.rows[0].token_digest,tokenDigest(token));
    assert.equal((await call('/finance/session',token)).json().operatorId,'cli-reviewer');
    const rotated = (await invoke('rotate','cli-reviewer')).stdout.trim();
    assert.notEqual(rotated,token);
    assert.equal((await call(queue,token)).statusCode,401);
    assert.equal((await call(queue,rotated)).statusCode,200);
    assert.equal((await invoke('revoke','cli-reviewer')).stdout,'');
    assert.equal((await call(queue,rotated)).statusCode,401);
  });

  await t.test('two organizations sharing a payer and merchant can read and change only their own work items and evidence', async () => {
    const evidence = (purchaseId: string) => queue+'/purchases/'+purchaseId+'/evidence';
    async function fixture(org: string) {
      await manageWorkItemOperator(pool,['create-org',org]);
      const member = (await manageWorkItemOperator(pool,['create',org+'-ops','operations','read,open,collect-evidence,follow-up,assign,escalate,accept',org]))!;
      const reviewer = (await manageWorkItemOperator(pool,['create',org+'-finance','finance','read,accept',org]))!;
      const task = await seedGateway(pool,{origin:'https://merchant.example',payer,recipient:payee,organizationId:org});
      const p = await purchase('pending',task.taskId);
      // An internal source can include wallet/batch context. The tenant view
      // exposes only the three normalized purchase-specific observations.
      const internal = await pool.query('SELECT report FROM gateway_investigation_runs WHERE id=$1',[p.runId]);
      const raw = internal.rows[0].report;
      raw.snapshot.records.balanceEvidence = [{balance:'wallet-wide-marker'}];
      raw.checks.push({kind:'read-batch-calldata',data:{input:'batch-wide-marker'}});
      const {rows:[wide]} = await pool.query("INSERT INTO gateway_investigation_runs(request_id,actor,report) VALUES($1,'operations',$2) RETURNING id",
        [p.id,raw]);
      const projected = await call(evidence(p.id)+'/'+wide.id,member);
      assert.equal(projected.statusCode,200);
      assert.doesNotMatch(projected.body,/wallet-wide-marker|batch-wide-marker|balanceEvidence|taskBudget/);
      const captured = await call(evidence(p.id),member,{});
      assert.equal(captured.statusCode,201,captured.body);
      const report = captured.json();
      assert.equal(report.requestId,p.id);
      assert.equal(report.view,'purchase-evidence');
      assert.deepEqual(report.checks.map((c:{tool:string})=>c.tool),['gateway','delivery','journal','authorization','refund']);
      const created = await call(open({id:p.id,runId:report.runId}),member,request);
      assert.equal(created.statusCode,201,created.body);
      const item = created.json().id as string;
      assert.deepEqual((await call(queue+'/'+item+'/investigation',reviewer)).json(),report);
      assert.equal((await call(evidence(p.id),reviewer,{})).statusCode,403);
      assert.equal((await transition(item,member,'follow-up',1)).statusCode,200);
      const audit = await pool.query('SELECT operator_id FROM gateway_investigation_runs WHERE id=$1',[report.runId]);
      assert.equal(audit.rows[0].operator_id,org+'-ops');
      return {org,member,reviewer,purchaseId:p.id,runId:report.runId,item,task};
    }
    const a = await fixture('north'), b = await fixture('south');
    const initialMoney = await money();
    const {rows:beforeRuns} = await pool.query('SELECT id FROM gateway_investigation_runs ORDER BY id');
    for (const [own,other] of [[a,b],[b,a]] as const) {
      const {member,reviewer} = own;
      for (const suffix of ['', '?owner=operations&status=open', '?before=99999999']) {
        const page = (await call(queue+suffix,member)).json();
        assert.deepEqual(page.items.map((i:{id:string})=>i.id),[own.item]);
      }
      assert.equal((await call(queue+'/'+other.item,member)).body,(await call(queue+'/99999999',member)).body);
      for (const token of [member,reviewer]) {
        for (const path of [queue+'/'+other.item,queue+'/'+other.item+'/investigation',evidence(other.purchaseId)+'/'+other.runId,
          evidence(own.purchaseId)+'/'+other.runId,queue+'/'+oldItem.id]) {
          assert.equal((await call(path,token)).statusCode,404);
        }
        assert.equal((await call('/finance/gateway-purchases/'+other.purchaseId+'/investigation',token)).statusCode,401);
      }
      assert.equal((await call(evidence(other.purchaseId),member,{})).statusCode,404);
      assert.equal((await call(queue+'/purchases/'+other.purchaseId+'/trail',member)).statusCode,404);
      assert.equal((await call(open({id:other.purchaseId,runId:other.runId}),member,request)).statusCode,404);
      assert.equal((await call(open({id:own.purchaseId,runId:other.runId}),member,request)).statusCode,404);
      for (const action of ['follow-up','assign','escalate','accept']) {
        assert.equal((await transition(other.item,member,action,2,action==='assign'?{owner:'finance'}:{})).statusCode,404);
      }
      assert.equal((await transition(other.item,reviewer,'accept',2)).statusCode,404);
      assert.equal((await call(queue+'?organizationId='+other.org,member)).statusCode,400);
      assert.equal((await call(evidence(own.purchaseId),member,{organizationId:other.org})).statusCode,400);
      assert.equal((await call(queue+'/'+own.item,ops)).statusCode,404);
      const saved = (await call(queue+'/'+own.item,member)).json();
      assert.equal(saved.version,2);
      assert.equal(saved.events.length,2);
      assert.deepEqual(saved.events.map((e:{operatorId:string})=>e.operatorId),[own.org+'-ops',own.org+'-ops']);
    }
    assert.deepEqual((await pool.query('SELECT id FROM gateway_investigation_runs ORDER BY id')).rows,beforeRuns);
    assert.deepEqual(await money(),initialMoney);
    for (const own of [a,b]) {
      assert.equal((await transition(own.item,own.member,'escalate',2)).statusCode,200);
      assert.equal((await transition(own.item,own.member,'accept',3)).statusCode,403);
      assert.equal((await transition(own.item,own.reviewer,'accept',3)).json().status,'reviewed');
      const {rows:denials} = await pool.query(`SELECT request_id, organization_id, operator_id, action,
        method, route, status, reason FROM operator_access_denials WHERE operator_id=$1`,[own.org+'-ops']);
      assert.ok(denials.some(d => d.status===404 && d.method==='GET' && d.reason==='WORK_ITEM_NOT_FOUND'));
      assert.ok(denials.some(d => d.status===403 && d.action==='accept' && d.reason==='WORK_ITEM_FINANCE_OWNED'));
      assert.ok(denials.every(d => d.organization_id===own.org && d.request_id && d.route.startsWith('/finance/')));
      assert.ok(!JSON.stringify(denials).includes(own.member));
    }
    const legacyView = (await call(queue+'/'+oldItem.id+'/investigation',ops)).json();
    assert.equal(legacyView.view,'purchase-evidence');
    const tenantApp = buildApp(pool);
    try {
      const get = (url: string,token: string) => tenantApp.inject({url,headers:{authorization:'Bearer '+token}});
      assert.equal((await get(queue+'/'+a.item,a.reviewer)).statusCode,200);
      assert.equal((await get(queue+'/'+b.item,a.reviewer)).statusCode,404);
      assert.equal((await get('/finance/gateway-purchases/'+b.purchaseId+'/investigation',ops)).statusCode,503);
      assert.equal((await get('/finance/gateway-purchases/'+a.purchaseId+'/investigation',a.member)).statusCode,503);
    } finally { await tenantApp.close(); }
    await assert.rejects(pool.query('UPDATE agents SET organization_id=$2 WHERE id=$1',[a.task.agentId,b.org]),{code:'23514'});
    await assert.rejects(pool.query('UPDATE gateway_investigation_runs SET request_id=$1 WHERE id=$2',[b.purchaseId,a.runId]),{code:'23514'});
    await assert.rejects(pool.query(`INSERT INTO gateway_investigation_work_items(run_id,incident,planner,trace,organization_id)
      VALUES($1,'amount-mismatch','rules','{}',$2)`,[a.runId,b.org]),{code:'23514'});
    await assert.rejects(pool.query(`INSERT INTO gateway_investigation_runs(request_id,actor,operator_id,report)
      VALUES($1,'operations',$2,'{}')`,[b.purchaseId,a.org+'-ops']),{code:'23514'});
    await assert.rejects(pool.query(`INSERT INTO gateway_investigation_work_item_events(work_item_id,version,actor,action,owner,status,note,operator_id)
      VALUES($1,5,'operations','follow-up','finance','reviewed','Test note.',$2)`,[b.item,a.org+'-ops']),{code:'23514'});
  });
  await t.test('named routing keeps priority, deadline and replayable history independently of money',async()=>{
    const task=await purchase('pending'),token=(await manageWorkItemOperator(pool,['create','route-lead','operations','read,assign,open,escalate,follow-up']))!;
    const analyst=(await manageWorkItemOperator(pool,['create','route-analyst','operations','read,follow-up']))!;
    const w=(await call(open(task),token,request)).json(),base='/finance/operations/triage',path=base+'/payment/'+w.id+'/routing';
    const input={expectedVersion:1,assigneeId:'route-analyst',priority:'urgent',dueAt:'2025-01-01T12:00:00Z',note:'Escalate the overdue evidence request first.'};
    const moneyBefore=await money();
    assert.equal((await call(path,analyst,input)).statusCode,403);
    assert.equal((await call(path,token,{...input,assigneeId:'missing-user'})).statusCode,422);
    const duplicate=await Promise.all([call(path,token,input),call(path,token,input)]);
    assert.deepEqual(duplicate.map(r=>r.statusCode).sort(),[200,201],duplicate[0]!.body);
    assert.equal((await call(path,token,{...input,priority:'low'})).statusCode,409);
    const mine=(await call(base+'?queue=mine',analyst)).json();assert.equal(mine.items[0].id,w.id);assert.equal(mine.items[0].overdue,true);
    const original=(await call(queue+'/'+w.id,token)).json();assert.equal(original.events[0].routing.assigneeId,'route-analyst');
    await manageWorkItemOperator(pool,['revoke','route-analyst']);
    assert.ok((await call(base+'?queue=needs-owner',token)).json().items.some((r:{id:string})=>r.id===w.id));
    assert.equal((await transition(w.id,token,'escalate',2)).statusCode,200);
    const moved=(await call(queue+'/'+w.id,token)).json();assert.equal(moved.assigneeId,null);assert.equal(moved.owner,'finance');
    assert.equal(moved.events[0].routing.assigneeId,null);assert.equal(moved.events[1].routing.assigneeId,'route-analyst');
    assert.equal((await call(path,token,{...input,expectedVersion:3,assigneeId:null})).statusCode,403);
    assert.deepEqual(await money(),moneyBefore);
  });
});
