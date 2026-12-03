import type { PoolClient } from 'pg';
import { PaymentError } from './payments.js';
import { authorizeWorkItemWrite, type WorkItemActor } from './work-item-access.js';

export async function authorizeRefundReview(client:PoolClient, actor:WorkItemActor|undefined, rail:'base'|'gateway', id:string) {
  if (!actor) return 'finance-operator'; // Historical shared-finance entry point.
  if (!actor.operatorId || actor.identityKind!=='person' || actor.role!=='finance') throw new PaymentError(403,'NAMED_FINANCE_REQUIRED');
  await authorizeWorkItemWrite(client,actor,'approve-refund');
  const sql=rail==='gateway'
    ? `SELECT 1 FROM work_item_purchase_organizations o JOIN gateway_demo_purchases p USING(request_id)
       WHERE o.request_id=$1 AND o.organization_id=$2 AND p.network='arcTestnet'`
    : `SELECT 1 FROM payment_intents i JOIN research_tasks t ON t.id=i.task_id JOIN agents a ON a.id=t.agent_id
       WHERE i.id=$1 AND a.organization_id=$2 AND i.network='eip155:84532'`;
  if (!(await client.query(sql,[id,actor.organizationId])).rowCount) throw new PaymentError(404,'REFUND_SUBJECT_NOT_FOUND');
  return actor.operatorId;
}
