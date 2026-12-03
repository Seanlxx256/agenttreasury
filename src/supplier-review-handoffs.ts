import type {Pool,PoolClient} from 'pg';
import {transaction} from './db.js';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {PaymentError} from './payments.js';
import {authorizeWorkItemWrite,requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';
import type {AgreementDocument} from './billing-agreement-source.js';
import type {BillingTerms,FeeItem} from './supplier-billing.js';

export type FeeSubject={id:string;reviewId:string;requestId:string};
export type HandoffContent={
  format:'agenttreasury.supplier-review.v1';organizationId:string;network:'arc'|'arcTestnet';
  statement:{id:string;reference:string;merchantId:string;version:string;periodStart:string;periodEnd:string;contentHash:string;history?:{revision:number;supersedesId:string;reason:string;ancestors:{id:string;revision:number;contentHash:string}[]}};
  review:{id:string;capturedAt:string;evidenceHash:string};requestId:string;terms:BillingTerms;agreement:AgreementDocument|null;item:FeeItem;
  advisory:{id:string;planner:string;algorithm:string;model:string|null;status:string;result:Record<string,unknown>}|null;
};
export const receiptDigest=(receipt:Record<string,unknown>)=>evidenceDigest({format:'agenttreasury.supplier-handoff-receipt.v1',receipt});
const receipts='id::text,statement_id::text AS "statementId",review_id::text AS "reviewId",request_id AS "requestId",advisory_id::text AS "advisoryId",operator_id AS "operatorId",created_at AS "createdAt",evidence_sha256 AS "evidenceSha256"';
async function content(client:PoolClient,org:string,target:FeeSubject,advisoryId?:string|null):Promise<HandoffContent> {
  const {rows:[row]}=await client.query<{packet:HandoffContent|null}>(
    'SELECT public.supplier_handoff_content_v1($1,$2,$3,$4,$5) AS packet',[org,target.id,target.reviewId,target.requestId,advisoryId??null]);
  const result=row?.packet;
  if(!result)throw new PaymentError(404,'BILLING_ITEM_NOT_FOUND');
  if(advisoryId&&!result.advisory)throw new PaymentError(404,'ADVISORY_NOT_FOUND');
  if(result.advisory?.status==='running')throw new PaymentError(409,'ADVISORY_STILL_ACTIVE');
  return result;
}
export async function createFeeHandoff(pool:Pool,actor:WorkItemActor,target:FeeSubject,input:{attempt:string;advisoryId?:string}) {
  if(!actor.operatorId)throw new PaymentError(403,'NAMED_OPERATOR_REQUIRED');
  return transaction(pool,async client=>{
    await authorizeWorkItemWrite(client,actor,'follow-up');
    const scoped=[actor.organizationId,actor.operatorId,input.attempt];
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['fee-handoff:'+JSON.stringify(scoped)]);
    const {rows:[prior]}=await client.query(`SELECT ${receipts} FROM supplier_review_handoffs WHERE organization_id=$1 AND operator_id=$2 AND attempt=$3`,scoped);
    if(prior){
      if(prior.statementId!==target.id||prior.reviewId!==target.reviewId||prior.requestId!==target.requestId||prior.advisoryId!==(input.advisoryId??null))throw new PaymentError(409,'HANDOFF_ATTEMPT_CONFLICT');
      return {created:false,receipt:prior,receiptSha256:receiptDigest(prior)};
    }
    // The selected review, agreement text and terminal advisory are immutable. The package
    // intentionally contains only this request and the reviewed facts at that capture.
    const result=await content(client,actor.organizationId,target,input.advisoryId),digest=evidenceDigest(result);
    const {rows:[receipt]}=await client.query(`INSERT INTO supplier_review_handoffs(organization_id,operator_id,attempt,statement_id,review_id,request_id,advisory_id,evidence_sha256)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${receipts}`,[...scoped,target.id,target.reviewId,target.requestId,input.advisoryId??null,digest]);
    return {created:true,receipt,receiptSha256:receiptDigest(receipt)};
  });
}
export async function feeHandoffs(pool:Pool,actor:WorkItemActor,target:FeeSubject,before?:string){
  requireWorkItemPermission(actor,'read');
  return transaction(pool,async client=>{
    await content(client,actor.organizationId,target);
    const {rows}=await client.query(`SELECT ${receipts} FROM supplier_review_handoffs WHERE organization_id=$1 AND statement_id=$2 AND review_id=$3
      AND request_id=$4 AND ($5::bigint IS NULL OR id<$5) ORDER BY id DESC LIMIT 26`,[actor.organizationId,target.id,target.reviewId,target.requestId,before??null]);
    return {items:rows.slice(0,25),nextBefore:rows.length>25?rows[24].id:null};
  });
}
export async function readFeeHandoff(pool:Pool,actor:WorkItemActor,id:string){
  requireWorkItemPermission(actor,'read');
  return transaction(pool,async client=>{
    const {rows:[receipt]}=await client.query(`SELECT ${receipts} FROM supplier_review_handoffs WHERE organization_id=$1 AND id=$2`,[actor.organizationId,id]);
    if(!receipt)throw new PaymentError(404,'HANDOFF_NOT_FOUND');
    const material=await content(client,actor.organizationId,{id:receipt.statementId,reviewId:receipt.reviewId,requestId:receipt.requestId},receipt.advisoryId);
    if(evidenceDigest(material)!==receipt.evidenceSha256)throw new PaymentError(409,'HANDOFF_CONTENT_CHANGED');
    return {receipt,receiptSha256:receiptDigest(receipt),content:material};
  });
}
