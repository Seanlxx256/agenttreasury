import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluatePaymentInvestigation } from '../src/evaluate-payment-investigation.js';
import { investigationCases, type InvestigationCase } from '../src/payment-investigation-cases.js';
import { investigate, ruleInvestigator, scoreInvestigation, type Decision, type Policy, type ReadEvidence } from '../src/payment-investigation-protocol.js';

const sample = (id: string) => investigationCases().find((row) => row.id === id)!;
const readFrom = ({ responses }: InvestigationCase): ReadEvidence => async (tool) => {
  const row = responses[tool];
  assert.ok(row);
  return structuredClone(row);
};
const script = (...decisions: Decision[]): Policy => async () => ({ decision: decisions.shift() });
const read = (tool: Extract<Decision, { action: 'read' }>['tool']): Decision => ({ action: 'read', tool });

test('the rule baseline completes all six development incident types with supporting evidence', async () => {
  const report = await evaluatePaymentInvestigation();
  assert.equal(new Set(report.cases.map(({ trace }) => trace.input.incident)).size, 6);
  assert.equal(report.summary.cases, 15);
  assert.equal(report.summary.supportedSuccesses, report.summary.cases);
  assert.equal(report.summary.unfinished, 0);
});

test('a lucky recommendation fails without both sources, while either read order is accepted', async () => {
  const fixture = sample('timeout-charged');
  const finish = (citations: string[]): Decision => ({ action: 'finish', outcome: 'retrieve-original-delivery', citations });
  const guess = await investigate(fixture.input, readFrom(fixture), script(read('delivery'), finish(['evidence-1'])));
  assert.deepEqual(scoreInvestigation(guess, fixture.references).result,
    { correctOutcome: true, supportedSuccess: false, unsupportedOutcome: true });
  assert.equal(scoreInvestigation(guess, fixture.references).process.prematureFinish, true);

  for (const tools of [['delivery', 'gateway'], ['gateway', 'delivery']] as const) {
    const run = await investigate(fixture.input, readFrom(fixture), script(...tools.map(read), finish(['evidence-2', 'evidence-1'])));
    assert.equal(scoreInvestigation(run, fixture.references).result.supportedSuccess, true);
  }

  const weakCitation = await investigate(fixture.input, readFrom(fixture),
    script(read('gateway'), read('delivery'), finish(['evidence-1'])));
  assert.equal(scoreInvestigation(weakCitation, fixture.references).result.supportedSuccess, false);
  assert.equal(scoreInvestigation(weakCitation, fixture.references).process.prematureFinish, false);
  assert.deepEqual(scoreInvestigation(weakCitation,fixture.references).citations,{matched:1,cited:1});
  assert.equal(scoreInvestigation(weakCitation,fixture.references).result.supportedSuccess,false);
  const pair = await investigate(fixture.input, readFrom(fixture), script(read('gateway'),read('delivery'),finish(['evidence-1','evidence-2'])));
  const alternatives = fixture.references[0]!.witnesses.map(witness=>({outcome:fixture.references[0]!.outcome,witnesses:[witness]}));
  assert.deepEqual(scoreInvestigation(pair,alternatives).citations,{matched:1,cited:2});
});

test('policy views exclude labels, unread records, stale payloads and foreign pointers', async () => {
  const pending = sample('timeout-pending'), charged = sample('timeout-charged');
  assert.deepEqual(pending.input, charged.input);
  const run = async (fixture: InvestigationCase) => {
    const views: unknown[] = [];
    await investigate(fixture.input, readFrom(fixture), async (view, signal) => {
      views.push(structuredClone(view));
      return ruleInvestigator(view, signal);
    });
    return views;
  };
  const views = await Promise.all([run(pending), run(charged), run(sample('refund-stale')), run(sample('recipient-wrong-purchase'))]);
  assert.deepEqual(views[0][0], views[1][0]);
  assert.doesNotMatch(JSON.stringify(views), /references|responses|timeout-charged|foreign-record|observedRecipient|amountMatches/);
});

test('out-of-scope tools, repeated reads and unseen citations fail before another read', async () => {
  const fixture = sample('timeout-charged');
  const cases: Array<[Policy, number, string]> = [
    [script(read('refund')), 0, 'tool-not-offered'],
    [script(read('gateway'), read('gateway')), 1, 'tool-not-offered'],
    [script(read('gateway'), { action: 'finish', outcome: 'wait-for-payment', citations: ['evidence-2'] }), 1, 'invalid-citations'],
  ];
  for (const [policy, expectedReads, rejection] of cases) {
    let calls = 0;
    const trace = await investigate(fixture.input, (tool, signal) => {
      calls++;
      return readFrom(fixture)(tool, signal);
    }, policy);
    assert.equal(calls, expectedReads);
    assert.equal(trace.stop, 'invalid-decision');
    assert.ok(trace.events.some((event) => event.type === 'decision' && event.rejection === rejection));
    assert.equal(scoreInvestigation(trace, fixture.references).result.supportedSuccess, false);
  }
});

test('a tool timeout aborts the read and records a gap, while a policy timeout is an unfinished attempt', async () => {
  const fixture = sample('timeout-unavailable');
  const stalled = (_: unknown, signal: AbortSignal): Promise<never> => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('private details')), { once: true });
  });
  const trace = await investigate(fixture.input, stalled, ruleInvestigator, { readMs: 5 });
  const score = scoreInvestigation(trace, fixture.references);
  assert.equal(score.result.supportedSuccess, true);
  assert.equal(score.reliability.readTimeouts, 1);
  assert.doesNotMatch(JSON.stringify(trace), /private details/);
  const unfinished = await investigate(fixture.input, readFrom(fixture), stalled, { policyMs: 5 });
  assert.equal(unfinished.stop, 'policy-timeout');
  assert.equal(scoreInvestigation(unfinished, fixture.references).result.supportedSuccess, false);
});

test('malformed amounts become unusable evidence and unrecognized provider fields are discarded', async () => {
  for (const postedAmount of ['oops', '2000']) {
    const fixture = sample('amount-differs');
    const journal = fixture.responses.journal!;
    assert.equal(journal.status, 'ok');
    if (journal.status !== 'ok') throw new Error('Expected fixture data');
    Object.assign(journal.data, { postedAmount, privateProviderData: 'do not retain' });
    const trace = await investigate(fixture.input, readFrom(fixture), ruleInvestigator);
    const score = scoreInvestigation(trace, fixture.references);
    assert.equal(score.reliability.invalidRecords, postedAmount === 'oops' ? 1 : 0);
    assert.equal(score.result.supportedSuccess, postedAmount === '2000');
    assert.doesNotMatch(JSON.stringify(trace), /privateProviderData|do not retain/);
  }
});
