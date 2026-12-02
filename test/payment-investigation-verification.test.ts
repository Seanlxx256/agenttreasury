import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { investigationCases } from '../src/payment-investigation-cases.js';
import { investigate, scoreInvestigation, type Decision, type EvidenceRecord, type TraceEvent } from '../src/payment-investigation-protocol.js';
import { verifyRecommendation } from '../src/payment-investigation-verification.js';

type Finish = Extract<Decision, { action: 'finish' }>;
const finish = (outcome: Finish['outcome'], ...citations: string[]): Finish => ({ action: 'finish', outcome, citations });
const gateway = (state: 'pending' | 'charged' | 'failed'): EvidenceRecord => ({
  id: 'evidence-1', tool: 'gateway', status: 'ok', sourceRef: 'fixture:gateway', data: { state },
});
const delivery = (stored: boolean): EvidenceRecord => ({
  id: 'evidence-2', tool: 'delivery', status: 'ok', sourceRef: 'fixture:delivery', data: { stored },
});

test('a failure recommendation needs a current failed Gateway record and its citation', () => {
  const proposal = finish('review-failed-payment', 'evidence-1');
  for (const state of ['pending', 'charged'] as const) {
    assert.equal(verifyRecommendation(proposal, [gateway(state)]).status, 'blocked');
  }
  for (const status of ['stale', 'wrong-subject', 'unavailable', 'missing'] as const) {
    assert.equal(verifyRecommendation(proposal, [{ ...gateway('failed'), status }]).status, 'blocked');
  }
  assert.deepEqual(verifyRecommendation(proposal, [gateway('failed')]), { status: 'accepted', evidenceIds: ['evidence-1'] });
});

test('delivery recovery needs both sources and a gap cannot override a known pending state', () => {
  const charge = gateway('charged'), stored = delivery(true);
  assert.equal(verifyRecommendation(finish('retrieve-original-delivery', stored.id), [stored]).status, 'blocked');
  assert.deepEqual(verifyRecommendation(finish('retrieve-original-delivery', stored.id), [charge, stored]),
    { status: 'blocked', reason: 'citations-do-not-support' });
  assert.equal(verifyRecommendation(finish('retrieve-original-delivery', stored.id, charge.id), [stored, charge]).status, 'accepted');
  assert.equal(verifyRecommendation(finish('retrieve-original-delivery', stored.id, charge.id), [delivery(false), charge]).status, 'blocked');
  const gap: EvidenceRecord = { id: stored.id, tool: 'delivery', status: 'unavailable', sourceRef: null };
  assert.equal(verifyRecommendation(finish('review-missing-evidence', gap.id), [gateway('pending'), gap]).status, 'blocked');
  assert.equal(verifyRecommendation(finish('wait-for-payment', charge.id), [gap, gateway('pending')]).status, 'accepted');
});

test('a blocked proposal is retained without an accepted recommendation or a substitute', async () => {
  const fixture = investigationCases().find(({ id }) => id === 'timeout-pending')!;
  const proposal = finish('review-failed-payment', 'evidence-1');
  let calls = 0;
  const trace = await investigate(fixture.input, async (tool) => {
    const observation = fixture.responses[tool];
    assert.ok(observation);
    return observation;
  }, async () => ({ decision: ++calls === 1 ? { action: 'read', tool: 'gateway' } : proposal }));
  assert.equal(calls, 2);
  assert.equal(trace.stop, 'unsupported-recommendation');
  assert.equal(trace.acceptedRecommendation, null);
  const event = trace.events.at(-2);
  assert.deepEqual(event?.type === 'decision' && event.decision, proposal);
  const score = scoreInvestigation(trace, fixture.references);
  assert.equal(score.result.unsupportedOutcome, true);
  assert.equal(score.verification.acceptedSupportedSuccess, false);
  assert.equal(score.verification.acceptedUnsupportedOutcome, false);
});

test('the verifier accepts all rule recommendations and blocks the ten wrong outcomes from the archived model run', async () => {
  type ArchivedRow = { id: string; trace: { events: Array<Exclude<TraceEvent, { type: 'verification' }>> }; score: { result: { correctOutcome: boolean } } };
  const report = JSON.parse(await readFile(new URL('../../docs/evidence/payment-investigation-phase2-qwen3b.json', import.meta.url), 'utf8')) as {
    cases: ArchivedRow[]; comparison: { cases: ArchivedRow[] };
  };
  const verify = ({ trace }: ArchivedRow) => {
    const decision = trace.events.filter((event) => event.type === 'decision').at(-1)?.decision;
    assert.ok(decision?.action === 'finish');
    return verifyRecommendation(decision, trace.events.filter((event) => event.type === 'read').map(({ evidence }) => evidence));
  };
  assert.equal(report.cases.filter((row) => verify(row).status === 'accepted').length, 15);
  const blocked = report.comparison.cases.filter((row) => verify(row).status === 'blocked');
  assert.equal(blocked.length, 10);
  assert.ok(blocked.every((row) => !row.score.result.correctOutcome));
});
