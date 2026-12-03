import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { checkInvestigationFreshness } from './gateway-investigation-run.js';
import { presentWorkItemSource, sourceOwnershipJoin, type WorkItemSource } from './work-item-source.js';
import { workItemEvidence, type WorkItemIncident } from './gateway-work-item-evidence.js';
import { investigate, ruleInvestigator, type InvestigationTrace, type Policy } from './payment-investigation-protocol.js';
import { PaymentError } from './payments.js';
import { authorizeWorkItemWrite, platformFinance, requireWorkItemPermission, type WorkItemActor, type WorkItemRole } from './work-item-access.js';

type Status = 'open' | 'escalated' | 'reviewed';
type WorkItem = {
  id: string; runId: string; requestId: string; owner: WorkItemRole; status: Status;
  version: number; trace: InvestigationTrace; incident: WorkItemIncident;
};
export type WorkItemAction = ({ action: 'assign'; owner: WorkItemRole } |
  { action: 'escalate' | 'accept' | 'follow-up' }) & { expectedVersion: number; note: string };

async function event(client: PoolClient, id: string, actor: WorkItemActor, action: string, note: string) {
  await client.query(`INSERT INTO gateway_investigation_work_item_events(work_item_id,version,actor,action,owner,status,note,operator_id)
    SELECT id,version,$2,$3,owner,status,$4,$5 FROM gateway_investigation_work_items WHERE id=$1`, [id,actor.role,action,note,actor.operatorId]);
}

export async function openWorkItem(pool: Pool, requestId: string, runId: string, incident: WorkItemIncident,
  actor: WorkItemActor, model?: { name: string; policy: Policy; signal?: AbortSignal; fallbackToRules?: boolean }) {
  requireWorkItemPermission(actor, 'open');
  if (incident === 'balance-discrepancy' && !platformFinance(actor)) throw new PaymentError(403,'WALLET_SCOPE_REQUIRED');
  const { rows: [run] } = await pool.query<{ report: WorkItemSource; existingId: string | null }>(`
    SELECT r.report, w.id::text AS "existingId" FROM gateway_investigation_runs r ${sourceOwnershipJoin}
    LEFT JOIN gateway_investigation_work_items w ON w.run_id=r.id AND w.organization_id=p.organization_id AND w.incident=$3
    WHERE r.id=$1 AND r.request_id=$2 AND p.organization_id=$4`, [runId,requestId,incident,actor.organizationId]);
  if (!run) throw new PaymentError(404, 'INVESTIGATION_NOT_FOUND');
  if (run.existingId) return { id: run.existingId, created: false };
  const { snapshot, staleAtCompletion } = run.report;
  if (staleAtCompletion !== false || snapshot?.requestId !== requestId || !await snapshotCurrent(pool, requestId, snapshot.fingerprint)) {
    throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
  }
  const input = { incident, subject: requestId, revision: snapshot.fingerprint };
  const investigateWith = (policy:Policy) => investigate(input,workItemEvidence(snapshot,incident==='balance-discrepancy'),
    policy,{policyMs:10_000,signal:model?.signal});
  const primary = await investigateWith(model?.policy ?? ruleInvestigator);
  const fallback = model?.fallbackToRules && ['policy-unavailable','policy-timeout'].includes(primary.stop)
    ? {planner:'model',model:model.name,trace:primary} : null;
  const trace = fallback ? await investigateWith(ruleInvestigator) : primary;
  const selectedModel = fallback ? null : model?.name ?? null;
  if (trace.stop==='cancelled') throw new PaymentError(409,'WORK_ITEM_MODEL_CANCELLED');
  if (!await snapshotCurrent(pool, requestId, snapshot.fingerprint)) throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
  return transaction(pool, async (client) => {
    await authorizeWorkItemWrite(client, actor, 'open');
    const { rows: [created] } = await client.query<{ id: string }>(`
      INSERT INTO gateway_investigation_work_items(run_id,incident,planner,model,trace,organization_id,model_failure)
      SELECT r.id,$2,$3,$4,$5,p.organization_id,$8::jsonb FROM gateway_investigation_runs r ${sourceOwnershipJoin}
      WHERE r.id=$1 AND r.request_id=$6 AND p.organization_id=$7
      ON CONFLICT(run_id,incident) DO NOTHING RETURNING id::text AS id`,
    [runId,incident,selectedModel ? 'model' : 'rules',selectedModel,JSON.stringify(trace),requestId,actor.organizationId,fallback ? JSON.stringify(fallback) : null]);
    if (created) {
      await event(client, created.id, actor, 'opened', fallback ? 'Model service unavailable. Opened with verified rules on the same snapshot.' : 'Opened from the saved investigation snapshot.');
      return { id: created.id, created: true };
    }
    const { rows: [existing] } = await client.query<{ id: string }>(
      `SELECT w.id::text AS id ${workItems} WHERE w.run_id=$1 AND w.incident=$2 AND w.organization_id=$3`, [runId,incident,actor.organizationId]);
    if (!existing) throw new PaymentError(404, 'INVESTIGATION_NOT_FOUND');
    return { id: existing.id, created: false };
  });
}

async function snapshotCurrent(pool: Pool, requestId: string, fingerprint: string) {
  return (await checkInvestigationFreshness(pool, requestId, fingerprint)).status === 'unchanged';
}

const fields = `w.id::text AS id,w.run_id::text AS "runId",r.request_id AS "requestId",
  w.incident,w.planner,w.model,w.owner,w.assignee_id AS "assigneeId",w.priority,w.status,w.version,w.created_at AS "createdAt",w.updated_at AS "updatedAt",
  w.review_due_at AS "reviewDueAt",(w.status<>'reviewed' AND w.review_due_at<now()) AS overdue`;
const workItems = `FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id
  ${sourceOwnershipJoin} AND p.organization_id=w.organization_id`;
const visibleItem = `w.id=$1 AND p.organization_id=$2 AND (w.incident<>'balance-discrepancy' OR $3)`;

export async function listWorkItems(pool: Pool, actor: WorkItemActor, before?: string, owner?: WorkItemRole, status?: Status) {
  requireWorkItemPermission(actor,'read');
  const { rows } = await pool.query<{ id: string }>(`SELECT ${fields} ${workItems}
    WHERE w.organization_id=$4 AND ($1::bigint IS NULL OR w.id<$1) AND ($2::text IS NULL OR w.owner=$2)
      AND (w.incident<>'balance-discrepancy' OR $5)
      AND (CASE WHEN $3::text IS NULL THEN w.status<>'reviewed' ELSE w.status=$3 END)
    ORDER BY w.id DESC LIMIT 51`, [before ?? null,owner ?? null,status ?? null,actor.organizationId,platformFinance(actor)]);
  return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]!.id : null };
}

export async function readWorkItem(pool: Pool, id: string, actor: WorkItemActor) {
  requireWorkItemPermission(actor,'read');
  const { rows: [item] } = await pool.query<WorkItem & { events: unknown[] }>(`SELECT ${fields},w.trace,w.model_failure AS "modelFailure",
    (SELECT coalesce(jsonb_agg(x ORDER BY x.version DESC),'[]'::jsonb) FROM (
      SELECT version,actor,operator_id AS "operatorId",action,owner,status,note,routing,created_at AS "createdAt"
      FROM gateway_investigation_work_item_events WHERE work_item_id=w.id ORDER BY version DESC LIMIT 50
    ) x) AS events ${workItems} WHERE ${visibleItem}`, [id,actor.organizationId,platformFinance(actor)]);
  if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
  const freshness = await checkInvestigationFreshness(pool, item.requestId, item.trace.input.revision);
  return { ...item, freshness };
}

export async function readWorkItemInvestigation(pool: Pool, id: string, actor: WorkItemActor) {
  requireWorkItemPermission(actor,'read');
  const { rows: [source] } = await pool.query<{ runId: string; report: WorkItemSource }>(
    `SELECT r.id::text AS "runId",r.report ${workItems} WHERE ${visibleItem}`, [id,actor.organizationId,platformFinance(actor)]);
  if (!source) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
  return presentWorkItemSource(pool,source.runId,source.report,actor);
}

export async function readPurchaseTrail(pool: Pool, requestId: string, actor: WorkItemActor, before?: string) {
  requireWorkItemPermission(actor,'read');
  type ItemLink = {id:string;runId:string;incident:WorkItemIncident;status:Status};
  const {rows:[record]} = await pool.query<{
    requestId:string; dispute:{status:string;raisedAt:string;decidedAt:string|null}|null;
    refundRequest:{status:string;requestedAt:string;decidedAt:string|null}|null;
    broadcast:{status:string;submittedHash:string|null}|null;
    postedRefund:{hash:string;logIndex:number;postedAt:string;amountUnits:string}|null;
    items:ItemLink[];
  }>(`SELECT p.request_id AS "requestId",
    CASE WHEN d.request_id IS NOT NULL THEN jsonb_build_object('status',d.status,'raisedAt',d.raised_at,'decidedAt',d.decided_at,'decidedBy',d.decided_by) END AS dispute,
    CASE WHEN q.request_id IS NOT NULL THEN jsonb_build_object('status',q.status,'requestedAt',q.requested_at,
      'decidedAt',q.decided_at,'decidedBy',q.decided_by) END AS "refundRequest",
    CASE WHEN a.request_id IS NOT NULL THEN jsonb_build_object('status',a.status,'submittedHash',a.transaction_hash) END AS broadcast,
    CASE WHEN f.request_id IS NOT NULL THEN jsonb_build_object('hash',f.transaction_hash,'logIndex',f.log_index,
      'postedAt',f.posted_at,'amountUnits',j.amount::text) END AS "postedRefund",
    (SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY sort_id DESC),'[]') FROM
      (SELECT w.id AS sort_id,w.id::text AS id,w.run_id::text AS "runId",w.incident,w.status
       FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON w.run_id=r.id
       WHERE r.request_id=p.request_id AND w.organization_id=p.organization_id
       AND (w.incident<>'balance-discrepancy' OR $3) AND ($4::bigint IS NULL OR w.id<$4)
       ORDER BY w.id DESC LIMIT 51) item) AS items
    FROM work_item_purchase_organizations p LEFT JOIN gateway_delivery_disputes d USING(request_id)
    LEFT JOIN gateway_refund_requests q USING(request_id) LEFT JOIN gateway_refund_authorizations a USING(request_id)
    LEFT JOIN gateway_payment_refunds f USING(request_id) LEFT JOIN gateway_payment_journal j USING(request_id)
    WHERE p.request_id=$1 AND p.organization_id=$2`,[requestId,actor.organizationId,platformFinance(actor),before ?? null]);
  if (!record) throw new PaymentError(404,'GATEWAY_PURCHASE_NOT_FOUND');
  const items = record.items.slice(0,50).map(({id,runId,incident,status}) => ({id,runId,incident,status}));
  return {...record,items,next:record.items.length>50 ? items[49]!.id : null};
}

function checkTransition(item: WorkItem, action: WorkItemAction, actor: WorkItemRole) {
  if (item.owner === 'finance' && actor !== 'finance') throw new PaymentError(403, 'WORK_ITEM_FINANCE_OWNED');
  if (item.version !== action.expectedVersion) throw new PaymentError(409, 'WORK_ITEM_VERSION_CHANGED');
  if (item.status === 'reviewed') throw new PaymentError(409, 'WORK_ITEM_ALREADY_REVIEWED');
  if (action.action === 'accept' && (!item.trace.acceptedRecommendation
    || item.trace.acceptedRecommendation.outcome === 'review-missing-evidence')) {
    throw new PaymentError(409, 'WORK_ITEM_REQUIRES_FOLLOW_UP');
  }
}

export async function updateWorkItem(pool: Pool, id: string, action: WorkItemAction, actor: WorkItemActor) {
  requireWorkItemPermission(actor, action.action);
  const note = action.note.trim();
  if (!note || note.length > 2000) throw new PaymentError(400, 'WORK_ITEM_NOTE_REQUIRED');
  if (action.action === 'accept') {
    const { rows: [item] } = await pool.query<WorkItem>(`SELECT ${fields},w.trace ${workItems} WHERE ${visibleItem}`, [id,actor.organizationId,platformFinance(actor)]);
    if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
    checkTransition(item, action, actor.role);
    if (!await snapshotCurrent(pool, item.requestId, item.trace.input.revision)) {
      throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
    }
  }
  return transaction(pool, async (client) => {
    await authorizeWorkItemWrite(client, actor, action.action);
    const { rows: [item] } = await client.query<WorkItem>(`SELECT ${fields},w.trace ${workItems}
      WHERE ${visibleItem} FOR UPDATE OF w`, [id,actor.organizationId,platformFinance(actor)]);
    if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
    checkTransition(item, action, actor.role);
    let owner = item.owner, status = item.status;
    if (action.action === 'assign') {
      if (action.owner === owner || status === 'escalated') throw new PaymentError(409, 'INVALID_WORK_ITEM_ASSIGNMENT');
      owner = action.owner;
    } else if (action.action === 'escalate') {
      if (status === 'escalated') throw new PaymentError(409, 'WORK_ITEM_ALREADY_ESCALATED');
      owner = 'finance'; status = 'escalated';
    } else if (action.action === 'accept') {
      status = 'reviewed';
    }
    await client.query(`UPDATE gateway_investigation_work_items SET assignee_id=CASE WHEN owner<>$2 THEN NULL ELSE assignee_id END,owner=$2,status=$3,version=version+1,updated_at=now(),
      review_due_at=CASE WHEN $4 THEN least(review_due_at,now()+interval '4 hours') ELSE review_due_at END
      WHERE id=$1`, [id,owner,status,action.action === 'escalate']);
    const eventName = { assign:'assigned', escalate:'escalated', accept:'accepted', 'follow-up':'follow-up' } as const;
    await event(client, id, actor, eventName[action.action], note);
    return { id, owner, status, version: item.version + 1 };
  });
}
