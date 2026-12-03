import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePaymentInvestigation } from '../src/evaluate-payment-investigation.js';
import { investigationCases } from '../src/payment-investigation-cases.js';
import { evidenceBoundOutcomes, investigationDecisionSchema, modelInvestigator, promptForVariant, witnessOptions } from '../src/payment-investigation-model.js';
import { investigate, ruleInvestigator, scoreInvestigation, type InvestigationView } from '../src/payment-investigation-protocol.js';

const sample = investigationCases().find(({ id }) => id === 'timeout-charged')!;
const reply = (decision: unknown) => Response.json({
  message: { content: JSON.stringify(decision) }, prompt_eval_count: 10, eval_count: 4,
});

test('a delivery observation cannot establish a payment state even if the merchant has a result', () => {
  const delivery: InvestigationView = { ...sample.input, availableTools: ['gateway'], remainingReads: 2,
    evidence: [{ id: 'evidence-1', tool: 'delivery', status: 'ok', data: { stored: true }, sourceRef: null }] };
  const schema = investigationDecisionSchema(delivery, evidenceBoundOutcomes(delivery));
  assert.equal('anyOf' in schema, false);
  assert.deepEqual(schema.properties?.action, { const: 'read' });
  assert.deepEqual(schema.properties?.tool?.enum, ['gateway']);
  const payment = (state: 'pending' | 'failed' | 'charged'): InvestigationView => ({
    ...delivery, availableTools: [], remainingReads: 1, evidence: [...delivery.evidence,
      { id: 'evidence-2', tool: 'gateway', status: 'ok', data: { state }, sourceRef: null }],
  });
  assert.deepEqual(evidenceBoundOutcomes(payment('pending')), ['wait-for-payment']);
  assert.deepEqual(evidenceBoundOutcomes(payment('failed')), ['review-failed-payment']);
  assert.deepEqual(evidenceBoundOutcomes(payment('charged')), ['retrieve-original-delivery','contact-merchant']);
  assert.deepEqual(evidenceBoundOutcomes({ ...delivery, evidence: [payment('charged').evidence[1]!] }), []);
  for (const status of ['missing','unavailable','stale','wrong-subject'] as const) {
    assert.deepEqual(evidenceBoundOutcomes({ ...delivery, evidence: [
      { id: 'evidence-1', tool: 'gateway', status, sourceRef: null },
    ] }), ['review-missing-evidence']);
  }
});

test('the guided schema leaves record comparison to the model, and the verifier blocks a wrong choice', async () => {
  for (const id of ['amount-agrees', 'amount-differs']) {
    const fixture = investigationCases().find(row => row.id === id)!;
    const policy = modelInvestigator('fixture', async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const view = JSON.parse(body.messages[1].content);
      if (!view.evidence.length) return reply({action:'read',tool:'journal'});
      assert.deepEqual(body.format.properties.outcome.enum, ['records-agree','review-conflict']);
      return reply({action:'finish',outcome:'records-agree',citations:['evidence-1']});
    }, 'guided-schema-v1');
    const trace = await investigate(fixture.input, async tool => fixture.responses[tool]!, policy);
    assert.equal(trace.stop, id === 'amount-agrees' ? 'finished' : 'unsupported-recommendation');
  }
  assert.equal(promptForVariant('guided-schema-v1'), promptForVariant('guided-prompt-v1'));
  assert.notEqual(promptForVariant('baseline-v1'), promptForVariant('guided-prompt-v1'));
});

test('the human-label comparison stays on the original policy and checks the variant before inference', async () => {
  for (const variant of ['guided-prompt-v1', 'guided-schema-v1'] as const) {
    await assert.rejects(evaluatePaymentInvestigation({ model:'fixture', variant, review:{source:'unused',frozen:'unused'} }),
      /development or simulated-label run/);
  }
});

test('a model response that ignores the offered schema cannot finish on delivery alone', async () => {
  const policy = modelInvestigator('fixture', async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const view = JSON.parse(body.messages[1].content);
    return reply(view.evidence.length
      ? {action:'finish',outcome:'review-missing-evidence',citations:['evidence-1']}
      : {action:'read',tool:'delivery'});
  }, 'guided-schema-v1');
  const trace = await investigate(sample.input, async () => ({
    subject: sample.input.subject, revision: sample.input.revision, sourceRef:'opaque', status:'missing',
  }), policy);
  const last = trace.events.at(-1);
  assert.equal(trace.stop, 'invalid-decision');
  assert.equal(last?.type === 'decision' && last.rejection, 'outcome-not-offered');
  assert.equal(trace.acceptedRecommendation, null);
});

test('the witness policy changes only with the decisive observation in paired payment and refund cases', async () => {
  for (const stored of [true,false]) {
    const gateway = {id:'g',tool:'gateway',status:'ok',sourceRef:null,data:{state:'pending'}} as const;
    const delivery = {id:'d',tool:'delivery',status:'ok',sourceRef:null,data:{stored}} as const;
    const view:InvestigationView = {...sample.input,availableTools:[],remainingReads:1,evidence:[delivery,gateway]};
    assert.deepEqual(witnessOptions(view),{choices:['wait-for-payment'],ids:['g'],minCitations:1});
    const extra = modelInvestigator('fixture',async () => reply({action:'finish',outcome:'wait-for-payment',citations:['d','g']}),'witness-guided-v2');
    assert.equal((await extra(view,new AbortController().signal)).rejection,'citations-not-offered');
    const charged = witnessOptions({...view,evidence:[delivery,{...gateway,data:{state:'charged'}}]});
    assert.equal(charged.minCitations,2);
    assert.deepEqual(charged.choices,['retrieve-original-delivery','contact-merchant']);
  }
  for (const linked of [false,true]) for (const amountMatches of [false,true]) {
    const view:InvestigationView = {...sample.input,incident:'refund-disputed',availableTools:[],remainingReads:2,
      evidence:[{id:'r',tool:'refund',status:'ok',sourceRef:null,data:{linked,amountMatches}}]};
    assert.deepEqual(witnessOptions(view),{choices:[linked && amountMatches ? 'records-agree' : 'review-conflict'],ids:['r'],minCitations:1});
  }
});

test('cancelling a live model turn retains previous evidence and aborts its transport', async () => {
  const controller = new AbortController();
  let aborted = false;
  const trace = await investigate(sample.input,async tool => sample.responses[tool]!,async (view,signal) => {
    if (!view.evidence.length) return {decision:{action:'read',tool:'gateway'}};
    signal.addEventListener('abort',()=>{aborted=true;},{once:true});
    queueMicrotask(()=>controller.abort());
    return await new Promise(()=>{});
  },{signal:controller.signal});
  assert.equal(trace.stop,'cancelled');
  assert.equal(aborted,true);
  assert.equal(trace.acceptedRecommendation,null);
  assert.equal(trace.events.filter(e=>e.type==='read').length,1);
});

test('the model chooses reads from the current view and finishes using both observed sources', async () => {
  const bodies: Array<{ messages: Array<{ content: string }> }> = [];
  const policy = modelInvestigator('fixture', async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    const view = JSON.parse(body.messages[1].content);
    bodies.push(body);
    assert.deepEqual(Object.keys(view).sort(), ['availableTools', 'evidence', 'incident', 'remainingReads']);
    assert.equal(view.evidence.some((row: object) => Object.hasOwn(row, 'sourceRef')), false);
    if (!view.evidence.length) return reply({ action: 'read', tool: 'delivery' });
    if (view.evidence.length === 1) return reply({ action: 'read', tool: 'gateway' });
    return reply({ action: 'finish', outcome: 'retrieve-original-delivery', citations: ['evidence-1', 'evidence-2'] });
  });
  const trace = await investigate(sample.input, async (tool) => {
    const observation = sample.responses[tool];
    assert.ok(observation);
    return observation;
  }, policy);
  assert.equal(bodies.length, 3);
  assert.equal(scoreInvestigation(trace, sample.references).result.supportedSuccess, true);
  assert.doesNotMatch(JSON.stringify(bodies), /synthetic-purchase|revision-2|timeout-charged|fixture:delivery/);
  assert.deepEqual(trace.events.filter((event) => event.type === 'decision').map(({ usage }) => usage),
    Array.from({ length: 3 }, () => ({ inputTokens: 10, outputTokens: 4 })));
});

test('model transport, malformed responses and invalid actions produce distinct failures without reading', async () => {
  const failures: Array<[() => Promise<Response>, string, string]> = [
    [async () => { throw new Error('private detail'); }, 'policy-unavailable', 'model-transport-error'],
    [async () => new Response('', { status: 503 }), 'policy-unavailable', 'model-http-error'],
    [async () => Response.json({ message: { content: '{bad' } }), 'invalid-decision', 'invalid-model-json'],
    [async () => new Response('x'.repeat(65537)), 'invalid-decision', 'model-response-too-large'],
    [async () => reply({ action: 'read', tool: 'refund' }), 'invalid-decision', 'tool-not-offered'],
  ];
  for (const [request, stop, rejection] of failures) {
    let reads = 0;
    const trace = await investigate(sample.input, async () => { reads++; throw new Error(); }, modelInvestigator('fixture', request));
    assert.equal(reads, 0);
    assert.equal(trace.stop, stop);
    assert.equal(trace.events[0]?.type === 'decision' && trace.events[0].rejection, rejection);
    assert.equal(scoreInvestigation(trace, sample.references).result.supportedSuccess, false);
    assert.doesNotMatch(JSON.stringify(trace), /private detail/);
  }
});

test('the comparison retains failed attempts and rejects a model digest change', async () => {
  async function run(drift: boolean) {
    let metadataReads = 0, failedOne = false;
    const captured: unknown[] = [];
    const result = await evaluatePaymentInvestigation({
      model: 'fixture', capture: async (event) => { captured.push(event); },
      request: async (url, init) => {
        if (String(url).endsWith('/version')) return Response.json({ version: 'fixture' });
        if (String(url).endsWith('/tags')) {
          const changed = ++metadataReads > 1 && drift;
          return Response.json({ models: [{ name: 'fixture', digest: (changed ? 'b' : 'a').repeat(64), size: 2_000_000 }] });
        }
        if (!failedOne) { failedOne = true; return new Response('', { status: 503 }); }
        const body = JSON.parse(String(init?.body));
        const view = JSON.parse(body.messages[1].content) as InvestigationView;
        return reply((await ruleInvestigator(view, init!.signal!)).decision);
      },
    });
    return { result, captured };
  }
  const { result, captured } = await run(false);
  assert.equal(result.summary.supportedSuccesses, 15);
  assert.equal(result.comparison?.summary.supportedSuccesses, 14);
  assert.equal(result.comparison?.summary.unfinished, 1);
  assert.equal(result.comparison?.summary.tokens.callsWithoutCompleteUsage, 1);
  assert.deepEqual(result.comparison?.differsFromRules, [{ id: 'timeout-pending', rulesSupported: true, modelSupported: false }]);
  assert.equal(captured.length, 31);
  await assert.rejects(run(true), /model or server changed/);
});
