import type { Pool } from 'pg';
import { PaymentError } from './payments.js';
import { workItemEvidence,type WorkItemIncident } from './gateway-work-item-evidence.js';
import { checkInvestigationFreshness } from './gateway-investigation-run.js';
import { investigate,ruleInvestigator,type Policy } from './payment-investigation-protocol.js';
import { readAdvisoryRuns,runAdvisory } from './operator-advisory-runs.js';
import { platformFinance,requireWorkItemPermission,type WorkItemActor } from './work-item-access.js';
import { sourceOwnershipJoin,type WorkItemSource } from './work-item-source.js';

async function original(pool:Pool,actor:WorkItemActor,id:string) {
  requireWorkItemPermission(actor,'read');
  const {rows:[record]}=await pool.query<{incident:WorkItemIncident;requestId:string;report:WorkItemSource}>(`SELECT w.incident,r.request_id AS "requestId",r.report
    FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id ${sourceOwnershipJoin}
    WHERE w.id=$1 AND w.organization_id=$2 AND p.organization_id=w.organization_id AND (w.incident<>'balance-discrepancy' OR $3)`,
    [id,actor.organizationId,platformFinance(actor)]);
  if (!record) throw new PaymentError(404,'WORK_ITEM_NOT_FOUND');
  return record;
}
export async function listWorkItemShadows(pool:Pool,actor:WorkItemActor,id:string,before?:string) {
  const src=await original(pool,actor,id);
  return readAdvisoryRuns(pool,actor,{kind:'work-item',id,subject:src.requestId},before);
}
export async function shadowWorkItem(pool:Pool,actor:WorkItemActor,id:string,attempt:string,model:string,policy:Policy,caller?:AbortSignal) {
  requireWorkItemPermission(actor,'open');const src=await original(pool,actor,id);
  const snap=src.report.snapshot,input={incident:src.incident,subject:src.requestId,revision:snap.fingerprint};
  const parent={kind:'work-item' as const,id,subject:src.requestId};
  return runAdvisory(pool,actor,parent,{attempt,model,planner:'model',algorithm:'witness-guided-v2'},caller,async signal=>{
    const evidence=()=>workItemEvidence(snap,src.incident==='balance-discrepancy');
    const rules=await investigate(input,evidence(),ruleInvestigator,{signal});
    const candidate=await investigate(input,evidence(),policy,{signal,policyMs:12_000});
    const freshness=await checkInvestigationFreshness(pool,src.requestId,snap.fingerprint);
    return {stop:candidate.stop,mode:'shadow',sourceRevision:snap.fingerprint,freshness:freshness.status,
      agrees:rules.acceptedRecommendation!==null && candidate.acceptedRecommendation!==null?
        rules.acceptedRecommendation.outcome===candidate.acceptedRecommendation.outcome:null,rules,candidate};
  });
}
