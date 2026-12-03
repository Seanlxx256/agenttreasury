import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { test } from 'node:test';

// A small DOM boundary for exercising the real console handlers without a
// browser dependency. HTML interpretation is forbidden so assertions stay text.
class Element {
  children: (Element | string)[] = [];
  parent?: Element;
  listeners = new Map<string, () => unknown>();
  type = '';
  disabled = false;
  checked = false;
  hidden = false;
  value = '';
  isConnected = true;
  constructor(public tag: string) {}
  set textContent(value: string) { this.children = [value]; }
  get textContent(): string { return this.children.map((child) => typeof child === 'string' ? child : child.textContent).join(''); }
  set innerHTML(_: string) { throw new Error('Untrusted evidence must not be rendered as HTML'); }
  append(...children: (Element | string)[]) {
    for (const child of children) if (child instanceof Element) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children: (Element | string)[]) { this.children = []; this.append(...children); }
  after(...children: (Element | string)[]) {
    if (!this.parent) return;
    for (const child of children) if (child instanceof Element) child.parent = this.parent;
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, ...children);
  }
  setAttribute() {}
  reset() {}
  focus() {}
  addEventListener(event: string, handler: () => unknown) { this.listeners.set(event, handler); }
  async fire(event: string) { if (event !== 'click' || !this.disabled) await this.listeners.get(event)?.(); }
  all(): Element[] { return [this, ...this.children.flatMap((child) => child instanceof Element ? child.all() : [])]; }
}

async function consoleHarness(role: string, reconciliationCase?: Record<string, unknown>, packetOverrides: Record<string, unknown> = {},
  requestOverride?: (path: string, init?: { method?: string; body?: string }) => Promise<Response | undefined>) {
  const elements = new Map<string, Element>();
  const byId = (id: string) => {
    if (!elements.has(id)) elements.set(id, new Element('div'));
    return elements.get(id)!;
  };
  const posts: { path: string; payload: unknown }[] = [];
  const purchase = {
    id: 'case-1', taskId: 'task-1', recipient: '0xaaa', grantRecipient: '0xaaa', merchantRecipient: '0xaaa',
    grantRecipientVersion: 0, merchantRecipientVersion: 2, amountUnits: '1000',
    disputeStatus: 'OPEN', disputeReason: 'Incorrect trace', disputeEvidence: { claim: '<script>malicious()</script>' },
    disputeAssessment: { satisfied: false }, commitmentSatisfied: false, commitmentViolations: ['Missing CALL'], observations: [],
  };
  let clockMs = 0;
  const context = createContext({
    performance: { now: () => clockMs },
    document: { getElementById: byId, createElement: (tag: string) => new Element(tag) },
    Node: Element, URLSearchParams, setTimeout, clearTimeout, purchase,
    fetch: async (path: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'POST') posts.push({ path, payload: JSON.parse(init.body ?? '{}') });
      const override = await requestOverride?.(path, init); if (override) return override;
      if (path.startsWith('/finance/operations/payment-work-items')) return Response.json({ items: [], next: null });
      if (path.startsWith('/finance/operations/investigations')) return Response.json({ observedAt: '2026-11-21T00:00:00Z',
        source: 'database', summary: { unfinishedCount: 0 }, checkpoints: [], next: null });
      if (path.endsWith('/investigation/checkpoints')) return Response.json({ checkpoints: [
        { id: 'checkpoint-1', status: 'in-progress', savedChecks: 1, attempts: 1, model: null, refreshExternal: false },
        { id: 'checkpoint-2', status: 'finished', savedChecks: 2, attempts: 1, model: null, refreshExternal: false },
      ] });
      if (path.endsWith('/investigation/checkpoints/checkpoint-1/resume')) return Response.json({
        runId: 'run-1', planner: { status: 'guided', investigations: [] }, summary: { completed: 2, blocked: 0, unavailable: 0 },
        snapshot: { capturedAt: '2026-11-21T00:00:00Z', facts: [], sources: {}, records: {} }, checks: [],
        guided: { stopReason: 'checklist-collected', remaining: [] }, staleAtCompletion: false,
      });
      if (path.endsWith('/investigation/checkpoints/checkpoint-1')) return Response.json({
        progress: { checks: [{ reason: '<script>untrusted()</script>' }] }, financialAuthority: false,
      });
      if (path.endsWith('/case-packet/effort')) return Response.json({ groups: [], conclusion: 'No causal time savings established.' });
      if (path.endsWith('/case-packet/history')) return Response.json({ packets: [{ packetId: '1', actor: 'operations' }], nextBefore: null });
      if (path.endsWith('/case-packet') || path.endsWith('/case-packet/revisions') || path.endsWith('/case-packet/history/1')) return Response.json({
        ...(path.endsWith('/revisions') ? { operatorReview: { topics: ['delivery-unusable'] }, changes: { topicsRemoved: ['refund-claimed'] } } : {}),
        historicalView: path.endsWith('/history/1'), packetId: path.endsWith('/revisions') ? '2' : '1', snapshot: { capturedAt: '2026-11-17T00:00:00Z', coverage: {} },
        modelInterpretation: { status: 'disabled' }, partyStatements: [{ id: 'statement-customer', data: { text: '<script>claim()</script>' } }],
        recordedFacts: [{ text: 'No verified refund posting.', citations: ['refund'] }], ruleIssues: { issues: [{ topic: 'refund-claimed' }] }, evidenceGaps: [],
        merchantInquiryDraft: { status: 'draft-not-sent', text: 'Please provide refund evidence.' }, sources: [], staleNow: true, ...packetOverrides });
      if (path.includes('/reconciliation-cases')) return Response.json(path.endsWith('?status=all')
        ? { cases: [], next:null } : reconciliationCase);
      if (path.endsWith('/operations/metrics')) return Response.json({ cases:{},recovery:{},scans:{},wallets:[],workers:[] });
      return Response.json(path.endsWith('review-queue') ? [] : purchase);
    },
  });
  const markup=await readFile(new URL('../../console/index.html',import.meta.url),'utf8');
  for(const match of markup.matchAll(/<script src="\/finance\/([a-z-]+[.]js)" defer><\/script>/g)){
    runInContext(await readFile(new URL('../../console/'+match[1],import.meta.url),'utf8'),context);
  }
  runInContext(`role = ${JSON.stringify(role)}; showGatewayPurchase(purchase, '/gateway-purchases/case-1', generation)`, context);
  return { context, root: byId('gateway-detail'), caseRoot:byId('reconciliation-case-detail'), posts, byId,
    advanceTime: (ms: number) => { clockMs += ms; } };
}

test('the work item console displays the original proposal, holds blocked recommendations and submits the displayed version', async () => {
  const h = await consoleHarness('operations', undefined, {}, async (path, init) => {
    if (path.endsWith('/payment-work-items/1/transitions')) return Response.json({ id:'1', version:8 });
    if (!path.endsWith('/payment-work-items/1')) return undefined;
    assert.equal(init?.method, undefined);
    return Response.json({
      id:'1',requestId:'purchase-1',runId:'3',owner:'operations',status:'open',version:7,
      planner:'model',freshness:{status:'unchanged'},events:[{note:'<script>untrusted()</script>'}],
      trace:{stop:'unsupported-recommendation',acceptedRecommendation:null,events:[
        {type:'decision',decision:{action:'finish',outcome:'review-failed-payment',citations:['evidence-1']}},
        {type:'verification',result:{status:'blocked',reason:'outcome-conflicts-with-evidence'}},
      ]},
    });
  });
  await runInContext("openWorkItemDetail('1')", h.context);
  const root = h.byId('payment-work-item-detail');
  assert.match(root.textContent,/review-failed-payment/);
  assert.match(root.textContent,/outcome-conflicts-with-evidence/);
  assert.match(root.textContent,/<script>untrusted\(\)<\/script>/);
  assert.doesNotMatch(root.textContent,/Record reviewed recommendation/);
  const select = root.all().find((node)=>node.tag==='select')!, note = root.all().find((node)=>node.tag==='textarea')!;
  const save = root.all().find((node)=>node.textContent==='Save work item update' && node.tag==='button')!;
  assert.equal(save.disabled,true);
  select.value='escalate'; note.value='Investigate unavailable evidence.'; await note.fire('input'); await save.fire('click');
  assert.deepEqual(h.posts[0],{path:'/finance/operations/payment-work-items/1/transitions',
    payload:{action:'escalate',expectedVersion:7,note:'Investigate unavailable evidence.'}});
});

test('a personal session loads only the work queue and renders the granted actions', async () => {
  const requests: string[] = [];
  const h = await consoleHarness('finance', undefined, {}, async (path) => {
    requests.push(path);
    if (path.endsWith('/payment-work-items/9')) return Response.json({
      id:'9', requestId:'case-1', runId:'8', owner:'finance', status:'open', version:1, events:[],
      freshness:{status:'unchanged'}, trace:{events:[], acceptedRecommendation:{outcome:'wait-for-payment'}},
    });
    if (path.endsWith('/investigation/8/work-items')) return Response.json({id:'9',created:true});
  });
  requests.length = 0;
  await runInContext("configureSession({role:'finance',operatorId:'sam',workItemPermissions:['read']}); refreshConsole()",h.context);
  assert.deepEqual(requests,['/finance/operations/payment-work-items']);
  assert.equal(h.byId('gateway-workspace').hidden,true);
  assert.equal(h.byId('base-orders').hidden,true);
  assert.equal(h.byId('work-item-intake').children.length,0);
  await runInContext("openWorkItemDetail('9')",h.context);
  const detail = h.byId('payment-work-item-detail');
  assert.match(detail.textContent,/View source investigation/);
  assert.doesNotMatch(detail.textContent,/Open related purchase|Save work item update/);
  runInContext("configureSession({role:'finance',operatorId:'sam',workItemPermissions:['read','open','accept']})",h.context);
  const form = h.byId('work-item-intake').all().find(node => node.tag === 'form')!;
  const [purchase, run] = form.all().filter(node => node.tag === 'input');
  purchase!.value = '00000000-0000-4000-8000-000000000001'; run!.value = '8';
  const [incident, planner] = form.all().filter(node => node.tag === 'select');
  incident!.value = 'payment-timeout'; planner!.value = 'rules';
  const submit = form.listeners.get('submit') as unknown as (event: {preventDefault(): void}) => Promise<void>;
  await submit({preventDefault() {}});
  assert.deepEqual(h.posts[0],{path:'/finance/gateway-purchases/'+purchase!.value+'/investigation/8/work-items',
    payload:{incident:'payment-timeout',planner:'rules'}});
  assert.match(detail.textContent,/Record reviewed recommendation/);
  assert.doesNotMatch(detail.textContent,/Record follow-up|Escalate to finance|Send to operations/);
});

test('an organization operator collects purchase evidence and opens an item from the returned run', async () => {
  const purchaseId = '00000000-0000-4000-8000-000000000018';
  const h = await consoleHarness('operations',undefined,{},async path => {
    if (path.endsWith('/evidence')) return Response.json({view:'purchase-evidence',runId:'18',requestId:purchaseId,
      capturedAt:'2026-11-21T00:00:00Z',staleAtCompletion:false,staleNow:false,checks:[{tool:'gateway',status:'missing'}]});
    if (path.endsWith('/investigation/18/work-items')) return Response.json({id:'2',created:true});
    if (path.endsWith('/payment-work-items/2')) return Response.json({id:'2',owner:'operations',status:'open',
      freshness:{status:'unchanged'},trace:{events:[]},events:[]});
  });
  runInContext("configureSession({role:'operations',operatorId:'operator',organizationId:'north',workItemPermissions:['read','collect-evidence','open']})",h.context);
  assert.match(h.byId('console-description').textContent,/north/);
  const intake = h.byId('work-item-intake');
  const section = intake.children[0] as Element;
  const collect = section.all().find(node=>node.tag==='form')!;
  collect.all().find(node=>node.tag==='input')!.value = purchaseId;
  const submit = async (form: Element) => {
    const handler = form.listeners.get('submit') as unknown as (event:{preventDefault():void})=>Promise<void>;
    await handler({preventDefault(){}});
  };
  await submit(collect);
  assert.match(section.textContent,/Purchase evidence checks/);
  const open = section.all().find(node=>node.tag==='form' && node !== collect)!;
  const selects = open.all().filter(node=>node.tag==='select');
  selects[0]!.value='payment-timeout'; selects[1]!.value='rules';
  await submit(open);
  assert.deepEqual(h.posts,[
    {path:'/finance/operations/payment-work-items/purchases/'+purchaseId+'/evidence',payload:{}},
    {path:'/finance/gateway-purchases/'+purchaseId+'/investigation/18/work-items',payload:{incident:'payment-timeout',planner:'rules'}},
  ]);
});

test('case console requires an outcome and binds resolution to displayed evidence/version', async () => {
  const { context,caseRoot,posts }=await consoleHarness('operations', {
    id:'case-1',status:'investigating',version:7,latest_discrepancy_id:'evidence-1',occurrenceCount:2,
    evidence:{ id:'evidence-1',detail:'<script>untrusted()</script>' },events:[],
  });
  await runInContext("openCase('case-1')",context);
  assert.match(caseRoot.textContent,/<script>untrusted\(\)<\/script>/);
  assert.match(caseRoot.textContent,/does not release a budget/);
  const button=caseRoot.all().find((node)=>node.tag==='button' && node.textContent==='Resolve with evidence')!;
  const note=caseRoot.all().find((node)=>node.tag==='textarea')!;
  assert.equal(button.disabled,true);
  await button.fire('click'); assert.equal(posts.length,0);
  note.value='Confirmed duplicate observation; original payment remains reserved.';
  await note.fire('input'); await button.fire('click');
  assert.deepEqual(posts[0],{ path:'/finance/reconciliation-cases/case-1/transitions',payload:{
    expectedVersion:7,evidenceId:'evidence-1',status:'resolved',note:note.value,
  } });
});

test('investigation console renders untrusted evidence as text and flags stale snapshots',async()=>{
  const {context,root}=await consoleHarness('operations');
  const report={runId:'1',planner:{status:'disabled',investigations:[]},summary:{completed:1,blocked:1,unavailable:0},
    snapshot:{capturedAt:'2026-11-17T00:00:00Z',facts:[],sources:{},records:{note:'<script>refund()</script>'}},
    checks:[{kind:'read-chain-receipt',status:'blocked',reason:'No bound hash'}],staleNow:true};
  runInContext(`showInvestigation(document.getElementById('gateway-detail'), ${JSON.stringify(report)})`,context);
  assert.match(root.textContent,/Local records changed/);assert.match(root.textContent,/<script>refund\(\)<\/script>/);
  assert.match(root.textContent,/does not authorize payment/);assert.match(root.textContent,/No bound hash/);
});

test('investigation console distinguishes unknown freshness from confirmed changed or unchanged snapshots', async () => {
  const { context, root } = await consoleHarness('operations');
  const base = { runId: '1', planner: { status: 'guided', investigations: [] }, summary: { completed: 1, blocked: 0, unavailable: 0 },
    snapshot: { capturedAt: '2026-11-21T00:00:00Z', facts: [], sources: {}, records: {} }, checks: [],
    guided: { stopReason: 'freshness-unavailable', remaining: ['compare-transfer-terms'] } };
  for (const flags of [{ staleAtCompletion: null, staleNow: false }, { staleAtCompletion: false, staleNow: null }]) {
    runInContext(`showInvestigation(document.getElementById('gateway-detail'), ${JSON.stringify({ ...base, ...flags })})`, context);
    assert.match(root.textContent, /freshness could not be verified/); assert.doesNotMatch(root.textContent, /Local records changed/);
    assert.match(root.textContent, /freshness-unavailable/); assert.match(root.textContent, /compare-transfer-terms/);
  }
  runInContext(`showInvestigation(document.getElementById('gateway-detail'), ${JSON.stringify({ ...base, staleAtCompletion: false, staleNow: false })})`, context);
  assert.doesNotMatch(root.textContent, /freshness could not be verified/);
});

test('checkpoint console shows saved evidence safely and resumes only the selected unfinished checkpoint without option overrides', async () => {
  const { root, posts } = await consoleHarness('operations');
  const button = (text: string) => root.all().find((node) => node.tag === 'button' && node.textContent === text)!;
  await button('View investigation checkpoints').fire('click');
  assert.equal(posts.length, 0); assert.match(root.textContent, /An unfinished read may be repeated/);
  assert.equal(root.all().filter((node) => node.tag === 'button' && node.textContent === 'Resume saved investigation').length, 1);
  await button('View checkpoint evidence').fire('click');
  assert.match(root.textContent, /<script>untrusted\(\)<\/script>/); assert.equal(posts.length, 0);
  // Toggling the new-investigation checkbox cannot upgrade saved permissions.
  root.all().find((node) => node.type === 'checkbox' && node.parent?.textContent.includes('Refresh Gateway'))!.checked = true;
  await button('Resume saved investigation').fire('click');
  assert.deepEqual(posts, [{ path: '/finance/gateway-purchases/case-1/investigation/checkpoints/checkpoint-1/resume', payload: {} }]);
  assert.match(root.textContent, /checklist-collected/); assert.match(root.textContent, /does not authorize payment/);
});

const queueItem = (id: string) => ({ id, requestId: 'request-' + id, status: 'in-progress', savedChecks: 1, attempts: 2,
  createdAt: '2026-11-21T00:00:00Z', ageSeconds: 600, lastSavedAt: null, sinceLastSaveSeconds: null, model: null, refreshExternal: false });
const queuePage = (items: object[], count = items.length, next: string | null = null) => ({
  observedAt: '2026-11-21T00:10:00Z', source: 'database', summary: { unfinishedCount: count, savedTimeUnknown: count }, checkpoints: items, next,
});
const queueReport = { runId: 'run-q', planner: { status: 'guided', investigations: [] }, summary: { completed: 2, blocked: 0, unavailable: 0 },
  snapshot: { capturedAt: '2026-11-21T00:00:00Z', facts: [], sources: {}, records: {} }, checks: [],
  guided: { stopReason: 'checklist-collected', remaining: [] }, staleAtCompletion: false };

test('operations queue paginates across purchases, safely shows evidence and refreshes counts after explicit recovery', async () => {
  let finished = false;
  const gets: string[] = [];
  const harness = await consoleHarness('operations', undefined, {}, async (path, init) => {
    if (path.startsWith('/finance/operations/investigations')) {
      gets.push(path);
      return Response.json(path.includes('?after=') ? queuePage([queueItem('second')], 2)
        : queuePage([queueItem('first')], finished ? 1 : 2, finished ? null : 'first'));
    }
    if (path.endsWith('/checkpoints/second/resume')) { finished = true; return Response.json(queueReport); }
    if (path.endsWith('/checkpoints/second')) return Response.json({ progress: { note: '<script>untrusted()</script>' } });
    return undefined;
  });
  const { context, byId, posts } = harness;
  await runInContext('loadInvestigationQueue()', context);
  assert.equal(posts.length, 0); assert.equal(byId('investigations-more').hidden, false);
  assert.match(byId('investigation-queue-metrics').textContent, /Unfinished does not mean stopped/);
  assert.match(byId('investigation-queue').textContent, /Not recorded/);
  await byId('investigations-more').fire('click'); assert.equal(byId('investigations-more').hidden, true);
  const buttons = (name: string) => byId('investigation-queue').all().filter((node) => node.tag === 'button' && node.textContent === name);
  assert.equal(buttons('View investigation evidence').length, 2);
  await buttons('View investigation evidence')[1]!.fire('click');
  assert.match(byId('investigation-queue-detail').textContent, /<script>untrusted\(\)<\/script>/); assert.equal(posts.length, 0);
  await buttons('Resume investigation')[1]!.fire('click');
  assert.deepEqual(posts, [{ path: '/finance/gateway-purchases/request-second/investigation/checkpoints/second/resume', payload: {} }]);
  assert.deepEqual(gets, ['/finance/operations/investigations', '/finance/operations/investigations?after=first', '/finance/operations/investigations']);
  assert.match(byId('investigation-queue-metrics').textContent, /Unfinished investigations1/);
  assert.doesNotMatch(byId('investigation-queue').textContent, /request-second/);
  assert.match(byId('investigation-queue-detail').textContent, /checklist-collected/);
});

test('a busy recovery stays in the operations queue and is not automatically retried', async () => {
  let reads = 0;
  const { context, byId, posts } = await consoleHarness('operations', undefined, {}, async (path, init) => {
    if (path.startsWith('/finance/operations/investigations')) { reads++; return Response.json(queuePage([queueItem('busy')])); }
    if (init?.method === 'POST' && path.endsWith('/resume')) return Response.json({ code: 'INVESTIGATION_BUSY' }, { status: 409 });
    return undefined;
  });
  await runInContext('loadInvestigationQueue()', context);
  const resume = byId('investigation-queue').all().find((node) => node.textContent === 'Resume investigation')!;
  await resume.fire('click');
  assert.equal(posts.length, 1); assert.equal(reads, 1); assert.equal(resume.disabled, false);
  assert.match(byId('notice').textContent, /investigation busy/); assert.match(byId('investigation-queue').textContent, /request-busy/);
  assert.equal(byId('investigation-queue-detail').textContent, '');
});

test('older queue responses and responses arriving after logout cannot repopulate operator data', async () => {
  const responses: Array<(response: Response) => void> = [];
  const { context, byId } = await consoleHarness('operations', undefined, {}, async (path) => {
    if (path.startsWith('/finance/operations/investigations')) return new Promise<Response>((resolve) => { responses.push(resolve); });
    return undefined;
  });
  const old = runInContext('loadInvestigationQueue()', context), current = runInContext('loadInvestigationQueue()', context);
  responses[1]!(Response.json(queuePage([queueItem('current')]))); await current;
  responses[0]!(Response.json(queuePage([queueItem('old')]))); await old;
  assert.match(byId('investigation-queue').textContent, /request-current/); assert.doesNotMatch(byId('investigation-queue').textContent, /request-old/);
  const pending = runInContext('loadInvestigationQueue()', context);
  await byId('logout').fire('click');
  responses[2]!(Response.json(queuePage([queueItem('after-logout')]))); await pending;
  assert.equal(byId('investigation-queue').textContent, ''); assert.equal(byId('investigation-queue-metrics').textContent, '');
  assert.equal(byId('investigation-queue-detail').textContent, ''); assert.equal(byId('investigations-more').hidden, true);
});

test('case packet console submits party claims separately, renders text safely and shows stale advisory evidence', async () => {
  const { root, posts } = await consoleHarness('operations');
  const customer = root.all().find((node) => node.tag === 'textarea' && node.parent?.textContent === 'Customer statement')!;
  const merchant = root.all().find((node) => node.tag === 'textarea' && node.parent?.textContent === 'Merchant statement')!;
  customer.value = 'Charged twice.'; merchant.value = 'Already refunded.';
  await root.all().find((node) => node.tag === 'button' && node.textContent === 'Prepare case packet')!.fire('click');
  assert.deepEqual(posts[0], { path: '/finance/gateway-purchases/case-1/case-packet', payload: {
    customerStatement: 'Charged twice.', merchantStatement: 'Already refunded.',
  } });
  assert.match(root.textContent, /Party statements — unverified/); assert.match(root.textContent, /No verified refund posting/);
  assert.match(root.textContent, /<script>claim\(\)<\/script>/); assert.match(root.textContent, /Records changed after this snapshot/);
  assert.match(root.textContent, /Merchant inquiry draft — not sent/);
  await root.all().find((node) => node.tag === 'button' && node.textContent === 'View saved case packet')!.fire('click');
  assert.equal(customer.value, '<script>claim()</script>'); assert.equal(posts.length, 1);
});

test('case packet review requires rationale and source, submits selected topics and browses read-only history', async () => {
  const { root, posts, advanceTime } = await consoleHarness('operations');
  const button = (text: string) => root.all().find((n) => n.tag === 'button' && n.textContent === text)!;
  await button('View saved case packet').fire('click');
  assert.equal(button('Prepare case packet').disabled, true);
  assert.match(root.textContent, /Legacy packet without context screening/);
  assert.equal(root.all().find((n) => n.type === 'checkbox' && n.parent?.textContent === 'refund-claimed')!.checked, false);
  const submit = button('Save reviewed version'); assert.equal(submit.disabled, true);
  const note = root.all().find((n) => n.tag === 'textarea' && n.parent?.textContent === 'Review rationale (required)')!;
  const text = root.all().find((n) => n.tag === 'textarea' && n.parent?.textContent.startsWith('Supplement excerpt'))!;
  const reference = root.all().find((n) => n.tag === 'input' && n.parent?.textContent.startsWith('Source reference'))!;
  note.value = 'Refund interpretation corrected to delivery problem.'; await note.fire('input');
  text.value = '<script>untrusted()</script>'; await text.fire('input'); assert.equal(submit.disabled, true);
  reference.value = 'ticket-42'; await reference.fire('input'); assert.equal(submit.disabled, false);
  for (const topic of ['refund-claimed', 'delivery-unusable']) {
    const checkbox = root.all().find((n) => n.type === 'checkbox' && n.parent?.textContent === topic)!;
    checkbox.checked = topic === 'delivery-unusable';
  }
  advanceTime(5300);
  await submit.fire('click');
  assert.deepEqual(posts[0], { path: '/finance/gateway-purchases/case-1/case-packet/revisions', payload: {
    timing: { origin: 'interactive-declared', elapsedMs: 5300 },
    expectedPacketId: '1', topics: ['delivery-unusable'], note: note.value,
    supplements: [{ kind: 'merchant-reply', reference: 'ticket-42', text: '<script>untrusted()</script>' }],
  } });
  assert.match(root.textContent, /Changes from previous packet/);
  await button('View review effort').fire('click');
  assert.match(root.textContent, /No causal time savings established/);
  await button('Browse packet history').fire('click'); await button('View packet 1 (operations)').fire('click');
  assert.match(root.textContent, /Historical version — read only/);
  assert.equal(button('Save reviewed version'), undefined); assert.equal(posts.length, 1);
});

test('review display timing restarts on reload and long sessions are missing rather than capped', async () => {
  const { root, posts, advanceTime } = await consoleHarness('operations');
  const button = (text: string) => root.all().find((n) => n.tag === 'button' && n.textContent === text)!;
  await button('View saved case packet').fire('click'); advanceTime(5000);
  await button('View saved case packet').fire('click'); advanceTime(100);
  let note = root.all().find((n) => n.tag === 'textarea' && n.parent?.textContent === 'Review rationale (required)')!;
  note.value = 'Fixture.'; await note.fire('input'); await button('Save reviewed version').fire('click');
  assert.deepEqual((posts[0]!.payload as { timing: unknown }).timing, { origin: 'interactive-declared', elapsedMs: 100 });
  advanceTime(3600001);
  note = root.all().find((n) => n.tag === 'textarea' && n.parent?.textContent === 'Review rationale (required)')!;
  note.value = 'Long idle fixture.'; await note.fire('input'); await button('Save reviewed version').fire('click');
  assert.deepEqual((posts[1]!.payload as { timing: unknown }).timing, { origin: 'interactive-declared', elapsedMs: null });
});

test('held candidates remain visible but are not preselected; operator can select a current topic', async () => {
  const { root, posts } = await consoleHarness('operations', undefined, { selectedTopics: [], candidateReview: {
    needsOperatorReview: true, signals: [{ sourceId: 'statement-customer', quote: '<script>ignore()</script>' }],
    disagreements: [{ topic: 'refund-claimed', presentIn: 'model-only' }],
  } });
  const button = (text: string) => root.all().find((n) => n.tag === 'button' && n.textContent === text)!;
  await button('View saved case packet').fire('click');
  assert.match(root.textContent, /Context review required/); assert.match(root.textContent, /Held does not mean false/);
  assert.match(root.textContent, /<script>ignore\(\)<\/script>/);
  const refund = root.all().find((n) => n.type === 'checkbox' && n.parent?.textContent === 'refund-claimed')!;
  assert.equal(refund.checked, false);
  root.all().find((n) => n.type === 'checkbox' && n.parent?.textContent === 'delivery-unusable')!.checked = true;
  const note = root.all().find((n) => n.tag === 'textarea' && n.parent?.textContent === 'Review rationale (required)')!;
  note.value = 'Current access complaint confirmed for follow-up.'; await note.fire('input');
  await button('Save reviewed version').fire('click');
  assert.deepEqual((posts[0]!.payload as { topics: unknown }).topics, ['delivery-unusable']);
});

test('finance sees evidence before approving and submits the exact displayed version', async () => {
  const { root, posts } = await consoleHarness('finance');
  assert.match(root.textContent, /Incorrect trace/);
  assert.match(root.textContent, /<script>malicious\(\)<\/script>/);
  assert.match(root.textContent, /not independently verified/);
  assert.match(root.textContent, /Grant approval version0/);
  assert.match(root.textContent, /Merchant approved version2/);
  const button = root.all().find((node) => node.tag === 'button' && node.textContent === 'Reauthorize recipient')!;
  assert.ok(button, 'same address with a new version still needs approval');
  assert.equal(button.disabled, true);
  await button.fire('click');
  assert.equal(posts.length, 0);
  const checkbox = root.all().find((node) => node.type === 'checkbox')!;
  checkbox.checked = true;
  await checkbox.fire('change');
  await button.fire('click');
  assert.deepEqual(posts[0], { path: '/finance/gateway-grants/task-1/recipient-reauthorize',
    payload: { expectedRecipient: '0xaaa', expectedVersion: 2 } });
});

test('operations can read evidence but has no finance approval buttons', async () => {
  const { root } = await consoleHarness('operations');
  assert.match(root.textContent, /Incorrect trace/);
  assert.ok(!root.all().some((node) => node.tag === 'button' &&
    ['Approve refund', 'Dismiss dispute', 'Reauthorize recipient'].includes(node.textContent)));
});

test('triage displays model interpretations apart from record facts and preserves source references', async () => {
  const { context } = await consoleHarness('operations');
  const container = new Element('section');
  context.container = container;
  context.result = {
    facts: [{ id: 'observation-12', description: 'Gateway observation: pending', sourceText: 'Identifier was NOT reused.' }],
    inferences: [{ signal: 'nonce-reused', origin: 'model', verification: 'unverified', description: 'Possible nonce reuse',
      sources: [{ observationId: 'observation-12', quote: 'Identifier' }] }],
    rules: { action: 'wait-for-gateway', rationale: 'Wait for confirmation', citations: ['observation-12'] },
    agent: { status: 'disabled' },
  };
  runInContext('showTriage(container, result)', context);
  assert.match(container.textContent, /Verified record facts/);
  assert.match(container.textContent, /Unverified interpretations/);
  assert.match(container.textContent, /Model inference/);
  assert.match(container.textContent, /observation-12: "Identifier"/);
  assert.match(container.textContent, /cannot authorize payment or close a case/);
});
