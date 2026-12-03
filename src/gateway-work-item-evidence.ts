import type { collectInvestigationSnapshot } from './gateway-investigation-run.js';
import { gatewayNetworkConfig } from './gateway-x402.js';
import type { Observation, Tool } from './payment-investigation-protocol.js';

export const workItemIncidents = ['payment-timeout', 'missing-delivery', 'amount-mismatch',
  'recipient-mismatch', 'refund-disputed', 'balance-discrepancy'] as const;
export type WorkItemIncident = typeof workItemIncidents[number];
type Snapshot = Awaited<ReturnType<typeof collectInvestigationSnapshot>>;
function normalizedHex(value:unknown,size:number) {
  return typeof value==='string' && value.length===2+size && /^0x[0-9a-f]+$/i.test(value)?value.toLowerCase():null;
}

// This adapter uses only the saved, sanitized purchase snapshot. Gateway data
// must agree with the local accounting state before it can support an outcome.
export function workItemEvidence(snapshot: Snapshot, includeWalletBatch = false) {
  const { purchase, journal, observations, refund } = snapshot.records;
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
    && observations.every(({evidence}) => !['charged','conflict'].includes(evidence.status))
    && !purchase.buyerHasDelivery && !purchase.sellerHasDelivery) {
    byTool.gateway = { ...gatewaySource, status: 'ok', data: { state: 'failed' } };
  } else if (gateway?.status === 'charged' && gateway.id && normalizedHex(gateway.txHash,64) && purchase.budgetStatus === 'spent'
    && observations.every(({evidence}) => !['failed','conflict'].includes(evidence.status)
      && (evidence.status !== 'charged' || (evidence.id === gateway.id && normalizedHex(evidence.txHash,64) === normalizedHex(gateway.txHash,64))))
    && journal?.transferId === gateway.id && normalizedHex(journal.batchHash,64) === normalizedHex(gateway.txHash,64) && journal.amount === purchase.amountUnits) {
    byTool.gateway = { ...gatewaySource, status: 'ok', data: { state: 'charged' } };
  }
  const deliverySource = source(`purchase-snapshot:${snapshot.requestId}:delivery`);
  // An unusable or already received result belongs to delivery dispute review.
  byTool.delivery = purchase.buyerHasDelivery || purchase.commitmentSatisfied === false
    ? { ...deliverySource, status: 'unavailable' }
    : { ...deliverySource, status: 'ok', data: { stored: purchase.sellerHasDelivery } };
  const journalSource = source(`purchase-snapshot:${snapshot.requestId}:authorization-journal`);
  const authorized = purchase.authorization;
  const payer=normalizedHex(purchase.payer,40),recipient=normalizedHex(purchase.recipient,40),nonce=normalizedHex(purchase.nonce,64);
  const signedRecipient=normalizedHex(authorized?.to,40);
  const linkedAuthorization=!!payer && !!nonce && normalizedHex(authorized?.from,40)===payer && normalizedHex(authorized?.nonce,64)===nonce;
  const authorization = source(`gateway_demo_purchases:${snapshot.requestId}:authorization`);
  byTool.authorization = !authorized ? { ...authorization, status: 'missing' }
    : linkedAuthorization && recipient && signedRecipient
      ? { ...authorization, status:'ok', data:{authorizedRecipient:recipient, observedRecipient:signedRecipient} }
      : { ...authorization, status:'unavailable' };
  const refundSource = source(`gateway_payment_refunds:${snapshot.requestId}`);
  byTool.refund = !refund ? { ...refundSource, status:'missing' }
    : refund.recordedHash && typeof refund.postedAmount === 'string' && journal
      ? { ...refundSource, status:'ok', data:{
          linked:refund.recordedRequestId === snapshot.requestId && (purchase.network === 'arcTestnet' || purchase.network === 'arc')
            && refund.recordedNetwork === gatewayNetworkConfig(purchase.network).network
            && (!refund.submittedHash || refund.submittedHash === refund.recordedHash),
          amountMatches:refund.postedAmount === purchase.amountUnits && refund.postedAmount === journal.amount } }
      : { ...refundSource, status:'unavailable' };
  if (includeWalletBatch) {
    const scan = snapshot.records.balanceEvidence[0];
    const balanceSource = source(scan ? `gateway_balance_scans:${scan.scanId}` : `purchase-snapshot:${snapshot.requestId}:balance`);
    const batch = scan?.verification === 'verified' ? scan.batches?.find(b => b.hash === journal?.batchHash) : undefined;
    byTool.balance = scan?.verification === 'verified' && batch && scan.linkage.some(link => link.batchHash === batch.hash
      && link.rawBatchConsistency === 'verified' && link.historicalTerms === 'matched')
      ? { ...balanceSource, status:'ok', data:{chainDelta:batch.onchainDelta,ledgerDelta:batch.journalDelta} }
      : { ...balanceSource, status:scan ? 'unavailable' : 'missing' };
  }
  byTool.journal = !journal
    ? { ...journalSource, status: 'missing' }
    : typeof authorized?.value === 'string' && authorized.value === purchase.amountUnits && linkedAuthorization
      && recipient && signedRecipient === recipient
      ? { ...journalSource, status: 'ok', data: { authorizedAmount: authorized.value, postedAmount: journal.amount } }
      : { ...journalSource, status: 'unavailable' };
  return async <T extends Tool>(tool: T): Promise<Observation<T>> => {
    const observation = byTool[tool];
    if (!observation) return { ...source(`purchase-snapshot:${snapshot.requestId}`), status: 'unavailable' };
    return observation;
  };
}

// Field provenance for the operator. Source references are scoped to this
// purchase; model input never includes wallet aggregates or party statements here.
export function workItemComparisons(snapshot: Snapshot) {
  const { purchase, journal, refund, observations } = snapshot.records;
  const requestId = snapshot.requestId;
  const gateway = observations[0];
  const field = (table:string, id:string, name:string, value:unknown, observedAt:unknown) => ({
    record:`${table}:${id}`, field:name, value:value ?? null,
    observedAt:observedAt ?? null, capturedAt:snapshot.capturedAt,
  });
  const expected = (key:string,value:unknown) => field('gateway_demo_purchases',requestId,key,value,purchase.authorizedAt);
  const booked = (key:string,value:unknown) => field('gateway_payment_journal',requestId,key,value,journal?.postedAt);
  const observed = (key:string,value:unknown) => field('gateway_payment_observations',gateway?.id ?? 'missing',key,value,gateway?.observedAt);
  const comparisons = [
    {subject:'recipient', left:expected('recipient',purchase.recipient), right:expected('authorization.to',purchase.authorization?.to)},
    {subject:'payment-amount', left:expected('authorization.value',purchase.authorization?.value), right:booked('amount',journal?.amount)},
    {subject:'refund-amount', left:booked('amount',journal?.amount),
      right:field('gateway_payment_journal',requestId,'amount',refund?.postedAmount,journal?.postedAt)},
  ];
  if (gateway?.evidence?.status === 'charged') {
    comparisons.push({subject:'transfer-id',left:observed('transferId',gateway.evidence.id),right:booked('transferId',journal?.transferId)},
      {subject:'batch-hash',left:observed('txHash',gateway.evidence.txHash),right:booked('batchHash',journal?.batchHash)});
  }
  return comparisons.map(row => {
    const size=row.subject==='recipient'?40:row.subject==='batch-hash'?64:0;
    const left=size?normalizedHex(row.left.value,size):row.left.value,right=size?normalizedHex(row.right.value,size):row.right.value;
    return {...row,status:left===null||right===null?'incomplete':left===right?'equal':'different'};
  });
}
