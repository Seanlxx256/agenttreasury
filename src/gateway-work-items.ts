import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { checkInvestigationFreshness, type collectInvestigationSnapshot } from './gateway-investigation-run.js';
import { workItemEvidence, type WorkItemIncident } from './gateway-work-item-evidence.js';
import { investigate, ruleInvestigator, type InvestigationTrace, type Policy } from './payment-investigation-protocol.js';
import { PaymentError } from './payments.js';

export type WorkItemRole = 'operations' | 'finance';
type Status = 'open' | 'escalated' | 'reviewed';
type WorkItem = {
  id: string; runId: string; requestId: string; owner: WorkItemRole; status: Status;
  version: number; trace: InvestigationTrace; incident: WorkItemIncident;
};
export type WorkItemAction = ({ action: 'assign'; owner: WorkItemRole } |
  { action: 'escalate' | 'accept' | 'follow-up' }) & { expectedVersion: number; note: string };
type Run = { snapshot: Awaited<ReturnType<typeof collectInvestigationSnapshot>>; staleAtCompletion: boolean | null };

async function event(client: PoolClient, id: string, actor: WorkItemRole, action: string, note: string) {
  await client.query(`INSERT INTO gateway_investigation_work_item_events(work_item_id,version,actor,action,owner,status,note)
    SELECT id,version,$2,$3,owner,status,$4 FROM gateway_investigation_work_items WHERE id=$1`, [id,actor,action,note]);
}

export async function openWorkItem(pool: Pool, requestId: string, runId: string, incident: WorkItemIncident,
  actor: WorkItemRole, model?: { name: string; policy: Policy }) {
  const { rows: [run] } = await pool.query<{ report: Run; existingId: string | null }>(`
    SELECT r.report, w.id::text AS "existingId" FROM gateway_investigation_runs r
    LEFT JOIN gateway_investigation_work_items w ON w.run_id=r.id AND w.incident=$3
    WHERE r.id=$1 AND r.request_id=$2`, [runId,requestId,incident]);
  if (!run) throw new PaymentError(404, 'INVESTIGATION_NOT_FOUND');
  if (run.existingId) return { id: run.existingId, created: false };
  const { snapshot, staleAtCompletion } = run.report;
  if (staleAtCompletion !== false || snapshot?.requestId !== requestId || !await snapshotCurrent(pool, requestId, snapshot.fingerprint)) {
    throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
  }
  const trace = await investigate({ incident, subject: requestId, revision: snapshot.fingerprint },
    workItemEvidence(snapshot), model?.policy ?? ruleInvestigator, { policyMs: 10_000 });
  if (!await snapshotCurrent(pool, requestId, snapshot.fingerprint)) throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
  return transaction(pool, async (client) => {
    const { rows: [created] } = await client.query<{ id: string }>(`
      INSERT INTO gateway_investigation_work_items(run_id,incident,planner,model,trace)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(run_id,incident) DO NOTHING RETURNING id::text AS id`,
    [runId,incident,model ? 'model' : 'rules',model?.name ?? null,JSON.stringify(trace)]);
    if (created) {
      await event(client, created.id, actor, 'opened', 'Opened from the saved investigation snapshot.');
      return { id: created.id, created: true };
    }
    const { rows: [existing] } = await client.query<{ id: string }>(
      'SELECT id::text AS id FROM gateway_investigation_work_items WHERE run_id=$1 AND incident=$2', [runId,incident]);
    return { id: existing!.id, created: false };
  });
}

async function snapshotCurrent(pool: Pool, requestId: string, fingerprint: string) {
  return (await checkInvestigationFreshness(pool, requestId, fingerprint)).status === 'unchanged';
}

const fields = `w.id::text AS id,w.run_id::text AS "runId",r.request_id AS "requestId",
  w.incident,w.planner,w.model,w.owner,w.status,w.version,w.created_at AS "createdAt",w.updated_at AS "updatedAt",
  w.review_due_at AS "reviewDueAt",(w.status<>'reviewed' AND w.review_due_at<now()) AS overdue`;
const workItems = 'FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id';

export async function listWorkItems(pool: Pool, before?: string, owner?: WorkItemRole, status?: Status) {
  const { rows } = await pool.query<{ id: string }>(`SELECT ${fields} ${workItems}
    WHERE ($1::bigint IS NULL OR w.id<$1) AND ($2::text IS NULL OR w.owner=$2)
      AND (CASE WHEN $3::text IS NULL THEN w.status<>'reviewed' ELSE w.status=$3 END)
    ORDER BY w.id DESC LIMIT 51`, [before ?? null,owner ?? null,status ?? null]);
  return { items: rows.slice(0, 50), next: rows.length > 50 ? rows[49]!.id : null };
}

export async function readWorkItem(pool: Pool, id: string) {
  const { rows: [item] } = await pool.query<WorkItem & { events: unknown[] }>(`SELECT ${fields},w.trace,
    (SELECT coalesce(jsonb_agg(x ORDER BY x.version DESC),'[]'::jsonb) FROM (
      SELECT version,actor,action,owner,status,note,created_at AS "createdAt"
      FROM gateway_investigation_work_item_events WHERE work_item_id=w.id ORDER BY version DESC LIMIT 50
    ) x) AS events ${workItems} WHERE w.id=$1`, [id]);
  if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
  const freshness = await checkInvestigationFreshness(pool, item.requestId, item.trace.input.revision);
  return { ...item, freshness };
}

export async function readWorkItemInvestigation(pool: Pool, id: string) {
  const { rows: [source] } = await pool.query<{ runId: string; report: Run }>(
    `SELECT r.id::text AS "runId",r.report ${workItems} WHERE w.id=$1`, [id]);
  if (!source) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
  const { snapshot } = source.report;
  const freshness = await checkInvestigationFreshness(pool, snapshot.requestId, snapshot.fingerprint);
  return { ...source.report, runId: source.runId, staleNow: freshness.stale };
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

export async function updateWorkItem(pool: Pool, id: string, action: WorkItemAction, actor: WorkItemRole) {
  const note = action.note.trim();
  if (!note || note.length > 2000) throw new PaymentError(400, 'WORK_ITEM_NOTE_REQUIRED');
  if (action.action === 'accept') {
    const { rows: [item] } = await pool.query<WorkItem>(`SELECT ${fields},w.trace ${workItems} WHERE w.id=$1`, [id]);
    if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
    checkTransition(item, action, actor);
    if (!await snapshotCurrent(pool, item.requestId, item.trace.input.revision)) {
      throw new PaymentError(409, 'WORK_ITEM_EVIDENCE_NOT_CURRENT');
    }
  }
  return transaction(pool, async (client) => {
    const { rows: [item] } = await client.query<WorkItem>(`SELECT ${fields},w.trace ${workItems} WHERE w.id=$1 FOR UPDATE OF w`, [id]);
    if (!item) throw new PaymentError(404, 'WORK_ITEM_NOT_FOUND');
    checkTransition(item, action, actor);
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
    await client.query(`UPDATE gateway_investigation_work_items SET owner=$2,status=$3,version=version+1,updated_at=now(),
      review_due_at=CASE WHEN $4 THEN least(review_due_at,now()+interval '4 hours') ELSE review_due_at END
      WHERE id=$1`, [id,owner,status,action.action === 'escalate']);
    const eventName = { assign:'assigned', escalate:'escalated', accept:'accepted', 'follow-up':'follow-up' } as const;
    await event(client, id, actor, eventName[action.action], note);
    return { id, owner, status, version: item.version + 1 };
  });
}
