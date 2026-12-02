import type { collectInvestigationSnapshot } from './gateway-investigation-run.js';
import type { Observation, Tool } from './payment-investigation-protocol.js';

export const workItemIncidents = ['payment-timeout', 'missing-delivery', 'amount-mismatch'] as const;
export type WorkItemIncident = typeof workItemIncidents[number];
type Snapshot = Awaited<ReturnType<typeof collectInvestigationSnapshot>>;

// This adapter uses only the saved, sanitized purchase snapshot. Gateway data
// must agree with the local accounting state before it can support an outcome.
export function workItemEvidence(snapshot: Snapshot) {
  const { purchase, journal, observations } = snapshot.records;
  const byTool: { [T in Tool]?: Observation<T> } = {};
  const source = (sourceRef: string) => ({ subject: snapshot.requestId, revision: snapshot.fingerprint, sourceRef });
  const latest = observations[0];
  const gateway = latest?.evidence;
  const gatewaySource = source(latest ? `gateway_payment_observations:${latest.id}` : `purchase-snapshot:${snapshot.requestId}`);
  byTool.gateway = { ...gatewaySource, status: latest ? 'unavailable' : 'missing' };
  if (gateway?.status === 'pending' && gateway.id && purchase.budgetStatus === 'reserved' && !purchase.reviewRequired && !journal
    && observations.every(({ evidence }) => !['charged', 'failed', 'conflict'].includes(evidence.status))) {
    byTool.gateway = { ...gatewaySource, status: 'ok', data: { state: 'pending' } };
  } else if (gateway?.status === 'failed' && gateway.id && purchase.budgetStatus === 'released' && !journal
    && !purchase.buyerHasDelivery && !purchase.sellerHasDelivery) {
    byTool.gateway = { ...gatewaySource, status: 'ok', data: { state: 'failed' } };
  } else if (gateway?.status === 'charged' && gateway.id && gateway.txHash && purchase.budgetStatus === 'spent'
    && journal?.transferId === gateway.id && journal.batchHash === gateway.txHash && journal.amount === purchase.amountUnits) {
    byTool.gateway = { ...gatewaySource, status: 'ok', data: { state: 'charged' } };
  }
  const deliverySource = source(`purchase-snapshot:${snapshot.requestId}:delivery`);
  // An unusable or already received result belongs to delivery dispute review.
  byTool.delivery = purchase.buyerHasDelivery || purchase.commitmentSatisfied === false
    ? { ...deliverySource, status: 'unavailable' }
    : { ...deliverySource, status: 'ok', data: { stored: purchase.sellerHasDelivery } };
  const journalSource = source(`purchase-snapshot:${snapshot.requestId}:authorization-journal`);
  const authorized = purchase.authorization;
  byTool.journal = !journal
    ? { ...journalSource, status: 'missing' }
    : typeof authorized?.value === 'string' && authorized.value === purchase.amountUnits && authorized.nonce === purchase.nonce
      && authorized.to === purchase.recipient && authorized.from === purchase.payer
      ? { ...journalSource, status: 'ok', data: { authorizedAmount: authorized.value, postedAmount: journal.amount } }
      : { ...journalSource, status: 'unavailable' };
  return async <T extends Tool>(tool: T): Promise<Observation<T>> => {
    const observation = byTool[tool];
    if (!observation) return { ...source(`purchase-snapshot:${snapshot.requestId}`), status: 'unavailable' };
    return observation;
  };
}
