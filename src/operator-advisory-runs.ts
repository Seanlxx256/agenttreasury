import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { PaymentError } from './payments.js';
import { reserveModelAdmission, runReservedModel } from './operator-model-admission.js';
import { authorizeWorkItemWrite, platformFinance, requireWorkItemPermission, type WorkItemActor } from './work-item-access.js';

type Parent={kind:'work-item'|'supplier-review';id:string;subject:string};
type Plan={attempt:string;planner:'rules'|'model';algorithm:string;model?:string};
const fields='id::text,attempt,planner,model,algorithm,generation,status,result,started_at AS "startedAt",finished_at AS "finishedAt"';
const parentColumn=(p:Parent)=>p.kind==='work-item'?'work_item_id':'fee_review_id';
async function checkParent(c:PoolClient,actor:WorkItemActor,p:Parent) {
  const exists=p.kind==='work-item'?
    await c.query(`SELECT 1 FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id
      WHERE w.organization_id=$1 AND w.id=$2 AND r.request_id=$3 AND (w.incident<>'balance-discrepancy' OR $4)`,[actor.organizationId,p.id,p.subject,platformFinance(actor)]):
    await c.query(`SELECT 1 FROM supplier_statement_reviews v JOIN supplier_statements s ON s.id=v.statement_id
      WHERE s.organization_id=$1 AND v.id=$2 AND v.report->'items' @> jsonb_build_array(jsonb_build_object('requestId',$3::text))`,[actor.organizationId,p.id,p.subject]);
  if (!exists.rowCount) throw new PaymentError(404,'ADVISORY_PARENT_NOT_FOUND');
}
export async function readAdvisoryRuns(pool:Pool,actor:WorkItemActor,p:Parent,before?:string) {
  requireWorkItemPermission(actor,'read');return transaction(pool,async c=>{
    await checkParent(c,actor,p);
    const {rows}=await c.query(`SELECT ${fields}, (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id::bigint),'[]'::jsonb)
      FROM (SELECT id::text,generation,event,occurred_at AS "occurredAt",lease_until AS "leaseUntil",operator_id AS "operatorId"
        FROM operator_advisory_attempt_events WHERE run_id=operator_advisory_runs.id ORDER BY id DESC LIMIT 30) e) AS history
      FROM operator_advisory_runs WHERE organization_id=$1 AND ${parentColumn(p)}=$2
      AND subject=$3 AND ($4::bigint IS NULL OR id<$4) ORDER BY id DESC LIMIT 11`,[actor.organizationId,p.id,p.subject,before ?? null]);
    const items=rows.slice(0,10);return {items,nextBefore:rows.length>10?items.at(-1)!.id:null};
  });
}
export async function runAdvisory(pool:Pool,actor:WorkItemActor,p:Parent,plan:Plan,caller:AbortSignal|undefined,
  execute:(signal:AbortSignal)=>Promise<{stop:string} & Record<string,unknown>>) {
  const lease=randomUUID(),column=parentColumn(p);
  const purpose=[p.kind,p.id,p.subject,plan.attempt].join(':');
  const claim=await transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'open');await checkParent(c,actor,p);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[purpose]);
    const {rows:[prior]}=await c.query(`SELECT ${fields},lease_until>clock_timestamp() AS active FROM operator_advisory_runs
      WHERE ${column}=$1 AND subject=$2 AND attempt=$3 AND organization_id=$4 FOR UPDATE`,[p.id,p.subject,plan.attempt,actor.organizationId]);
    if (prior) {
      if (prior.model!==(plan.model ?? null) || prior.planner!==plan.planner || prior.algorithm!==plan.algorithm) throw new PaymentError(409,'ADVISORY_ATTEMPT_CONFLICT');
      const {active,...publicRow}=prior;
      if(prior.status!=='running' || active) return {id:prior.id as string,replay:publicRow};
    }
    const admission=plan.planner==='model'&&!caller?.aborted?await reserveModelAdmission(c,actor,purpose):null;
    if(prior){
      await c.query(`UPDATE operator_advisory_runs SET lease_id=$2,lease_until=clock_timestamp()+interval '90 seconds',
        generation=generation+1,started_at=clock_timestamp(),operator_id=$3 WHERE id=$1`,[prior.id,lease,actor.operatorId]);
      return {id:prior.id as string,admission};
    }
    const {rows:[row]}=await c.query(`INSERT INTO operator_advisory_runs(organization_id,${column},subject,attempt,planner,algorithm,model,operator_id,lease_id,lease_until)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp()+interval '90 seconds') RETURNING id::text`,
      [actor.organizationId,p.id,p.subject,plan.attempt,plan.planner,plan.algorithm,plan.model ?? null,actor.operatorId,lease]);
    return {id:row.id as string,admission};
  });
  if(claim.replay) return {created:false,run:claim.replay};
  try {
    const result=caller?.aborted?{stop:'cancelled'}:claim.admission?await runReservedModel(pool,claim.admission,caller,execute):
      await execute(caller ?? AbortSignal.timeout(30_000));
    const status=result.stop==='finished'?'completed':result.stop==='cancelled'?'cancelled':'failed';
    const run=await transaction(pool,async c=>{
      await authorizeWorkItemWrite(c,actor,'open');await checkParent(c,actor,p);
      const {rows:[row]}=await c.query(`UPDATE operator_advisory_runs SET result=$3,status=$4,finished_at=clock_timestamp()
        WHERE id=$1 AND lease_id=$2 AND status='running' AND lease_until>clock_timestamp() RETURNING ${fields}`,[claim.id,lease,JSON.stringify(result),status]);
      if(!row) throw new PaymentError(409,'ADVISORY_LEASE_LOST');
      return row;
    });
    return {created:true,run};
  } catch(error) {
    const cancelled=error instanceof PaymentError&&error.code==='MODEL_REQUEST_CANCELLED';
    await pool.query(`UPDATE operator_advisory_runs SET status=$4,finished_at=clock_timestamp(),result=$3
      WHERE id=$1 AND lease_id=$2 AND status='running'`,[claim.id,lease,JSON.stringify({stop:error instanceof PaymentError?error.code:'investigation-unavailable'}),cancelled?'cancelled':'failed']);
    throw error;
  }
}
