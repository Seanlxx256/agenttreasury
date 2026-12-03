import type { Pool } from 'pg';
import { transaction } from './db.js';
import { checkInvestigationFreshness, runGatewayInvestigation } from './gateway-investigation-run.js';
import { workItemComparisons, workItemEvidence } from './gateway-work-item-evidence.js';
import { PaymentError } from './payments.js';
import { authorizeWorkItemWrite, requireWorkItemPermission, type WorkItemActor } from './work-item-access.js';

export type WorkItemSource = Pick<Awaited<ReturnType<typeof runGatewayInvestigation>>, 'snapshot' | 'staleAtCompletion'>;
// Bind both IDs inside the saved document to the relational parent before
// passing any part of the document to a planner or returning it to a caller.
export const sourceOwnershipJoin = `JOIN work_item_purchase_organizations p ON p.request_id=r.request_id
  AND r.report #>> '{snapshot,requestId}' = r.request_id::text
  AND r.report #>> '{snapshot,records,purchase,id}' = r.request_id::text
  AND r.report #>> '{snapshot,records,purchase,nonce}' = p.nonce`;

export async function presentWorkItemSource(pool: Pool, runId: string, report: WorkItemSource, actor: WorkItemActor) {
  const { snapshot } = report;
  const freshness = await checkInvestigationFreshness(pool, snapshot.requestId, snapshot.fingerprint);
  if (actor.operatorId === null && !(await pool.query("SELECT 1 FROM work_item_organizations WHERE id <> 'legacy' LIMIT 1")).rowCount) {
    return { ...report, runId, staleNow: freshness.stale };
  }
  const read = workItemEvidence(snapshot);
  const checks = await Promise.all((['gateway','delivery','journal','authorization','refund'] as const).map(async tool => ({tool, ...await read(tool)})));
  return { view: 'purchase-evidence', runId, requestId: snapshot.requestId, capturedAt: snapshot.capturedAt,
    revision: snapshot.fingerprint, staleAtCompletion: report.staleAtCompletion, staleNow: freshness.stale, checks,
    comparisons:workItemComparisons(snapshot) };
}

export async function readWorkItemSource(pool: Pool, requestId: string, runId: string, actor: WorkItemActor) {
  requireWorkItemPermission(actor, 'read');
  const { rows: [run] } = await pool.query<{ report: WorkItemSource }>(`SELECT r.report FROM gateway_investigation_runs r
    ${sourceOwnershipJoin} WHERE r.id=$1 AND r.request_id=$2 AND p.organization_id=$3`, [runId,requestId,actor.organizationId]);
  if (!run) throw new PaymentError(404, 'INVESTIGATION_NOT_FOUND');
  return presentWorkItemSource(pool,runId,run.report,actor);
}

export async function collectWorkItemSource(pool: Pool, requestId: string, actor: WorkItemActor) {
  requireWorkItemPermission(actor, 'collect-evidence');
  const ownedPurchase = 'SELECT 1 FROM work_item_purchase_organizations WHERE request_id=$1 AND organization_id=$2';
  const binding = [requestId, actor.organizationId];
  if (!(await pool.query(ownedPurchase, binding)).rowCount) throw new PaymentError(404, 'GATEWAY_PURCHASE_NOT_FOUND');
  // Local read-only tools. Tenant intake cannot initiate an external refresh.
  const report = await runGatewayInvestigation(pool, requestId);
  const runId = await transaction(pool, async client => {
    await authorizeWorkItemWrite(client, actor, 'collect-evidence');
    const { rows: [run] } = await client.query<{id:string}>(`INSERT INTO gateway_investigation_runs(request_id,actor,operator_id,report)
      SELECT $1,$3,$4,$5 WHERE EXISTS (${ownedPurchase} AND nonce=$6) RETURNING id::text`,
    [...binding,actor.role,actor.operatorId,report,report.snapshot.records.purchase.nonce]);
    if (!run) throw new PaymentError(404, 'GATEWAY_PURCHASE_NOT_FOUND');
    return run.id;
  });
  return presentWorkItemSource(pool,runId,report,actor);
}
