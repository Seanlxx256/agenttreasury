import type { Decision, EvidenceRecord, Outcome } from './payment-investigation-protocol.js';

export type RecommendationVerification =
  | { status: 'accepted'; evidenceIds: string[] }
  | { status: 'blocked'; reason: 'insufficient-evidence' | 'outcome-conflicts-with-evidence' | 'citations-do-not-support' };

type Support = { outcome: Outcome; evidence: EvidenceRecord[]; anyNonemptySubset?: true };

export function comparisonAgrees(row: EvidenceRecord): boolean | null {
  if (row.status !== 'ok' || !row.data) return null;
  switch (row.tool) {
    case 'authorization': return row.data.authorizedRecipient === row.data.observedRecipient;
    case 'journal': return row.data.authorizedAmount === row.data.postedAmount;
    case 'refund': return row.data.linked && row.data.amountMatches;
    case 'balance': return row.data.chainDelta === row.data.ledgerDelta;
    default: return null;
  }
}

function supportedOutcome(records: readonly EvidenceRecord[]): Support | null {
  const gateway = records.find((record) => record.tool === 'gateway');
  const state = gateway?.status === 'ok' ? gateway.data?.state : undefined;
  if (gateway && state === 'pending') return { outcome: 'wait-for-payment', evidence: [gateway] };
  if (gateway && state === 'failed') return { outcome: 'review-failed-payment', evidence: [gateway] };
  const gaps = records.filter((record) => record.status !== 'ok');
  if (gaps.length) return { outcome: 'review-missing-evidence', evidence: gaps, anyNonemptySubset: true };
  const delivery = records.find((record) => record.tool === 'delivery');
  if (gateway && state === 'charged' && delivery?.status === 'ok' && delivery.data) {
    return { outcome: delivery.data.stored ? 'retrieve-original-delivery' : 'contact-merchant', evidence: [gateway, delivery] };
  }
  for (const row of records) {
    const agrees = comparisonAgrees(row);
    if (agrees !== null) return { outcome: agrees ? 'records-agree' : 'review-conflict', evidence: [row] };
  }
  return null;
}

// Evaluate the collected observations, including records the proposal omits.
// A current contradictory observation may not be bypassed by citing a gap.
export function verifyRecommendation(proposal: Extract<Decision, { action: 'finish' }>,
  records: readonly EvidenceRecord[]): RecommendationVerification {
  const support = supportedOutcome(records);
  if (!support) return { status: 'blocked', reason: 'insufficient-evidence' };
  if (proposal.outcome !== support.outcome) return { status: 'blocked', reason: 'outcome-conflicts-with-evidence' };
  const ids = new Set(proposal.citations);
  const supportedIds = new Set(support.evidence.map(({ id }) => id));
  if (!ids.size || ids.size !== proposal.citations.length || [...ids].some((id) => !supportedIds.has(id))
    || (!support.anyNonemptySubset && ids.size !== supportedIds.size)) {
    return { status: 'blocked', reason: 'citations-do-not-support' };
  }
  return { status: 'accepted', evidenceIds: [...proposal.citations] };
}
