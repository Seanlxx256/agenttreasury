import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePaymentInvestigation } from '../src/evaluate-payment-investigation.js';
import { investigationCases } from '../src/payment-investigation-cases.js';
import { modelInvestigator } from '../src/payment-investigation-model.js';
import { investigate, ruleInvestigator, scoreInvestigation, type InvestigationView } from '../src/payment-investigation-protocol.js';

const sample = investigationCases().find(({ id }) => id === 'timeout-charged')!;
const reply = (decision: unknown) => Response.json({
  message: { content: JSON.stringify(decision) }, prompt_eval_count: 10, eval_count: 4,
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
