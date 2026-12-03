import type {Pool,PoolClient} from 'pg';
import {transaction} from './db.js';
import {PaymentError} from './payments.js';
import {authorizeWorkItemWrite,platformFinance,requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';
import {lockMerchant,requireCurrentStatementReview} from './supplier-billing-store.js';
import {readPurchaseTrail} from './gateway-work-items.js';

const fields='c.id::text,c.statement_id::text AS "statementId",c.request_id AS "requestId",c.version,c.status,c.awaiting_correction_review AS "awaitingCorrectionReview",c.assignee_id AS "assigneeId",c.priority,c.opened_at AS "openedAt",c.review_due_at AS "reviewDueAt",(c.status=\'open\' AND c.review_due_at<now()) AS overdue';

async function effectiveCorrection(db:Pool|PoolClient,org:string,originalId:string,requestId:string) {
  const {rows:[current]}=await db.query<{
    statementId:string;reviewId:string;originalReviewId:string;revision:number;requestPresent:boolean;
  }>(`SELECT current.id::text AS "statementId",r.id::text AS "reviewId",current.revision,
    (SELECT review_id::text FROM supplier_review_captures WHERE statement_id=original.id ORDER BY id DESC LIMIT 1) AS "originalReviewId",
    r.report->'items' @> jsonb_build_array(jsonb_build_object('requestId',$3::text)) AS "requestPresent"
    FROM supplier_statements original JOIN supplier_statements current ON
      (current.organization_id,current.merchant_id,current.reference)=(original.organization_id,original.merchant_id,original.reference)
    JOIN LATERAL (SELECT review_id FROM supplier_review_captures WHERE statement_id=current.id ORDER BY id DESC LIMIT 1) cap ON true
    JOIN supplier_statement_reviews r ON r.id=cap.review_id
    WHERE original.organization_id=$1 AND original.id=$2 AND current.revision>original.revision
    ORDER BY current.revision DESC LIMIT 1`,[org,originalId,requestId]);
  return current??null;
}
export async function listFeeCases(pool:Pool,actor:WorkItemActor,status:'open'|'resolved',before?:string) {
  requireWorkItemPermission(actor,'read');
  const {rows}=await pool.query(`SELECT ${fields},s.reference,s.merchant_id AS "merchantId" FROM supplier_fee_cases c JOIN supplier_statements s ON s.id=c.statement_id
    WHERE c.organization_id=$1 AND c.status=$2 AND ($3::bigint IS NULL OR c.id<$3) ORDER BY c.id DESC LIMIT 51`,[actor.organizationId,status,before??null]);
  return {items:rows.slice(0,50),nextBefore:rows.length>50?rows[49].id:null};
}
export async function feeCaseDetail(pool:Pool,actor:WorkItemActor,id:string) {
  requireWorkItemPermission(actor,'read');
  const {rows:[row]}=await pool.query(`SELECT ${fields},s.reference,c.supersedes_case_id::text AS "previousCaseId",
    (SELECT newer.id::text FROM supplier_fee_cases newer WHERE newer.supersedes_case_id=c.id) AS "replacementCaseId",
    EXISTS(SELECT 1 FROM supplier_statement_reviews v CROSS JOIN LATERAL jsonb_array_elements(v.report->'items') i
      WHERE v.statement_id=c.statement_id AND i->>'requestId'=c.request_id::text AND jsonb_typeof(i->'purchase')='object') AS "hasPurchase",
    (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.version DESC) FROM (SELECT version,action,note,routing,actor_role AS role,operator_id AS "operatorId",
      review_id::text AS "reviewId",work_item_id::text AS "workItemId",created_at AS "createdAt" FROM supplier_fee_case_events WHERE case_id=c.id ORDER BY version DESC LIMIT 100) e) AS events
    FROM supplier_fee_cases c JOIN supplier_statements s ON s.id=c.statement_id WHERE c.id=$1 AND c.organization_id=$2`,[id,actor.organizationId]);
  if(!row)throw new PaymentError(404,'SUPPLIER_CASE_NOT_FOUND');
  const correction=row.awaitingCorrectionReview?await effectiveCorrection(pool,actor.organizationId,row.statementId,row.requestId):null;
  return {...row,correction,purchaseTrail:row.hasPurchase?await readPurchaseTrail(pool,row.requestId,actor):null};
}

export async function feeCaseHistory(pool:Pool,actor:WorkItemActor,id:string,kind:'events'|'decisions',before?:string) {
  requireWorkItemPermission(actor,'read');
  const scoped=await pool.query('SELECT statement_id,request_id FROM supplier_fee_cases WHERE id=$1 AND organization_id=$2',[id,actor.organizationId]);
  if(!scoped.rowCount)throw new PaymentError(404,'SUPPLIER_CASE_NOT_FOUND');
  const parent=scoped.rows[0];
  const page=kind==='events'
    ?await pool.query(`SELECT version::text AS cursor,version,action,note,routing,actor_role AS role,operator_id AS "operatorId",review_id::text AS "reviewId",
      work_item_id::text AS "workItemId",created_at AS "createdAt" FROM supplier_fee_case_events
      WHERE case_id=$1 AND ($2::bigint IS NULL OR version<$2) ORDER BY version DESC LIMIT 51`,[id,before??null])
    :await pool.query(`SELECT d.id::text AS cursor,d.id::text,d.review_id::text AS "reviewId",d.action,d.reason,d.role,d.operator_id AS "operatorId",d.created_at AS "createdAt"
      FROM supplier_statement_decisions d JOIN supplier_statement_reviews r ON r.id=d.review_id
      WHERE r.statement_id=$1 AND d.request_id=$2 AND ($3::bigint IS NULL OR d.id<$3) ORDER BY d.id DESC LIMIT 51`,[parent.statement_id,parent.request_id,before??null]);
  return {items:page.rows.slice(0,50),nextBefore:page.rows.length>50?page.rows[49].cursor as string:null};
}

export async function updateFeeCase(pool:Pool,actor:WorkItemActor,id:string,body:{expectedVersion:number;action:'follow-up'|'link-work-item'|'resolve'|'acknowledge-correction';note:string;reviewId:string;workItemId?:string}) {
  const financialReview=body.action==='resolve'||body.action==='acknowledge-correction';
  if(financialReview&&actor.role!=='finance')throw new PaymentError(403,'FINANCE_REQUIRED');
  if(body.action==='acknowledge-correction'&&(!actor.operatorId||actor.identityKind!=='person'))throw new PaymentError(403,'NAMED_FINANCE_APPROVAL_REQUIRED');
  if(!body.note.trim())throw new PaymentError(422,'DECISION_REASON_REQUIRED');
  if((body.action==='link-work-item')!==!!body.workItemId)throw new PaymentError(422,'INVALID_FEE_CASE_LINK');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,financialReview?'accept':'follow-up');
    if(financialReview){
      const {rows:[supplier]}=await c.query(`SELECT s.merchant_id FROM supplier_fee_cases c JOIN supplier_statements s ON s.id=c.statement_id
        WHERE c.id=$1 AND c.organization_id=$2`,[id,actor.organizationId]);
      if(!supplier)throw new PaymentError(404,'SUPPLIER_CASE_NOT_FOUND');
      await lockMerchant(c,actor.organizationId,supplier.merchant_id);
    }
    const {rows:[row]}=await c.query(`SELECT c.statement_id::text AS "statementId",c.request_id AS "requestId",c.version,c.status,c.awaiting_correction_review FROM supplier_fee_cases c
      WHERE c.id=$1 AND c.organization_id=$2 FOR UPDATE`,[id,actor.organizationId]);
    if(!row)throw new PaymentError(404,'SUPPLIER_CASE_NOT_FOUND');
    const {rows:[prior]}=await c.query(`SELECT version,action,note,operator_id,review_id::text,work_item_id::text,actor_role FROM supplier_fee_case_events
      WHERE case_id=$1 AND version=$2`,[id,body.expectedVersion+1]);
    if(prior&&prior.action===body.action&&prior.note===body.note.trim()&&prior.operator_id===actor.operatorId&&prior.actor_role===actor.role&&
      prior.review_id===body.reviewId&&prior.work_item_id===(body.workItemId??null))return {id,version:prior.version,created:false};
    if(row.version!==body.expectedVersion||row.status==='resolved')throw new PaymentError(409,'SUPPLIER_CASE_VERSION_CONFLICT');
    if(body.action==='acknowledge-correction'){
      if(!row.awaiting_correction_review)throw new PaymentError(409,'NO_WITHDRAWN_CHARGE_TO_REVIEW');
      const current=await effectiveCorrection(c,actor.organizationId,row.statementId,row.requestId);
      if(!current||current.reviewId!==body.reviewId)throw new PaymentError(409,'REFRESH_BILLING_EVIDENCE');
      await requireCurrentStatementReview(c,actor,current.statementId,current.reviewId);
      if(current.requestPresent){
        const accepted=await c.query("SELECT 1 FROM supplier_statement_decisions WHERE review_id=$1 AND request_id=$2 AND action='accept'",[current.reviewId,row.requestId]);
        if(!accepted.rowCount)throw new PaymentError(409,'REAPPEARING_CHARGE_REQUIRES_ACCEPTED_REVIEW');
      }
    }else{
      const review=await c.query(`SELECT 1 FROM supplier_statement_reviews WHERE statement_id=$1 AND id=$2
      AND report->'items' @> jsonb_build_array(jsonb_build_object('requestId',$3::text))`,[row.statementId,body.reviewId,row.requestId]);
      if(!review.rowCount)throw new PaymentError(404,'STATEMENT_REVIEW_NOT_FOUND');
    }
    if(body.action==='link-work-item'){
      const scoped=await c.query("SELECT 1 FROM supplier_statement_reviews v CROSS JOIN LATERAL jsonb_array_elements(v.report->'items') i WHERE v.id=$1 AND i->>'requestId'=$2 AND jsonb_typeof(i->'purchase')='object'",[body.reviewId,row.requestId]);
      if(!scoped.rowCount)throw new PaymentError(404,'WORK_ITEM_NOT_FOUND');
      const related=await c.query(`SELECT 1 FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id
        WHERE w.id=$1 AND w.organization_id=$2 AND r.request_id=$3 AND (w.incident<>'balance-discrepancy' OR $4)`,
        [body.workItemId,actor.organizationId,row.requestId,platformFinance(actor)]);
      if(!related.rowCount)throw new PaymentError(404,'WORK_ITEM_NOT_FOUND');
      // A tenant case must never reveal that a platform-wide wallet incident exists.
      if((await c.query("SELECT 1 FROM gateway_investigation_work_items WHERE id=$1 AND incident='balance-discrepancy'",[body.workItemId])).rowCount){
        throw new PaymentError(403,'WALLET_SCOPE_REQUIRED');
      }
    }
    if(body.action==='resolve'){
      await requireCurrentStatementReview(c,actor,row.statementId,body.reviewId);
      const accepted=await c.query("SELECT 1 FROM supplier_statement_decisions WHERE review_id=$1 AND request_id=$2 AND action='accept'",[body.reviewId,row.requestId]);
      if(!accepted.rowCount)throw new PaymentError(409,'ACCEPTED_BILLING_REVIEW_REQUIRED');
    }
    const version=row.version+1;
    await c.query(`UPDATE supplier_fee_cases SET version=$2,status=$3,
      awaiting_correction_review=awaiting_correction_review AND $3='open' WHERE id=$1`,[id,version,financialReview?'resolved':'open']);
    await c.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id,work_item_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,version,body.action,body.note.trim(),actor.role,actor.operatorId,body.reviewId,body.workItemId??null]);
    return {id,version,created:true};
  });
}
