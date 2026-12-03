import {bindAttachment,type AttachmentInput,type ApprovedAttachment} from './billing-attachments.js';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { evidenceDigest } from './gateway-balance-evidence.js';
import { PaymentError } from './payments.js';
import {meterSourceDigest,canonicalMeterEntries,type MeterInput} from './metered-fees.js';
import {bindAgreement,agreementPointer,type AgreementInput} from './billing-agreement-source.js';
import { normalizePartyDocument,type PartyReplyInput,type ReplyKind } from './supplier-party-replies.js';
import { reconcileUsage, type BillingTerms, type BuyerPurchase, type EvidenceKind, type UsageLine } from './supplier-billing.js';
import { authorizeWorkItemWrite, requireWorkItemPermission, type WorkItemActor } from './work-item-access.js';

type StatementInput={reference:string;version:string;start:string;end:string;lines:UsageLine[];supersedesId?:string;correctionReason?:string};
type Statement=StatementInput & {id:string;merchantId:string;contentHash:string;revision:number};
type Review={id:string;report:ReturnType<typeof reconcileUsage>;evidenceHash:string};
const termFields=`version,basis,unit_price::text AS "unitPrice",effective_from AS "effectiveFrom",clause,qualifications,meter,investigation_profile AS "investigationProfile",source_document-'text' AS origin`;
function presentTerms(row:BillingTerms) {
  const {origin,meter,investigationProfile,...stated}=row;return {...stated,...(investigationProfile?{investigationProfile}:{}),...(origin?{origin}:{}),...(meter?{meter}:{})};
}
const statementFields='id::text,merchant_id AS "merchantId",reference,version,period_start AS start,period_end AS end,content_hash AS "contentHash",lines,revision,supersedes_id::text AS "supersedesId",correction_reason AS "correctionReason"';
const reviewFields='id::text,evidence_hash AS "evidenceHash",report';

export async function lockMerchant(c:PoolClient,org:string,merchant:string) {
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['supplier-billing:'+org+':'+merchant]);
}
const ownership=`FROM gateway_demo_purchases p JOIN work_item_purchase_organizations o ON o.request_id=p.request_id
  LEFT JOIN gateway_task_grants g ON g.task_id=p.task_id LEFT JOIN gateway_merchants gm ON gm.id=g.merchant_id`;
const belongs=`o.organization_id=$1 AND p.network=(SELECT network FROM gateway_merchants WHERE id=$2) AND (p.merchant_id=$2 OR (p.merchant_id IS NULL AND g.merchant_id=$2
  AND lower(g.recipient)=lower(p.recipient) AND gm.network=p.network AND g.network=p.network AND strpos(p.endpoint,g.origin||'/')=1))`;
async function requireMerchant(c:PoolClient,org:string,merchant:string) {
  const {rowCount}=await c.query(`SELECT 1 FROM gateway_task_grants g JOIN research_tasks t ON t.id=g.task_id
    JOIN agents a ON a.id=t.agent_id WHERE a.organization_id=$1 AND g.merchant_id=$2
    UNION ALL SELECT 1 ${ownership} WHERE ${belongs} LIMIT 1`,[org,merchant]);
  if (!rowCount) throw new PaymentError(404,'SUPPLIER_NOT_FOUND');
}
function requireFinance(actor:WorkItemActor) {
  if (actor.role!=='finance') throw new PaymentError(403,'FINANCE_REQUIRED');
}
const instant=(t:string|Date)=>new Date(t).toISOString();

export async function recordBillingTerms(pool:Pool,actor:WorkItemActor,merchant:string,input:Omit<BillingTerms,'origin'|'attachments'>&{source?:AgreementInput}) {
  requireFinance(actor);
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'accept');
    await lockMerchant(c,actor.organizationId,merchant);
    await requireMerchant(c,actor.organizationId,merchant);
    const qualifications=input.qualifications ?? [];
    if((input.basis==='metered-usage')!==!!input.meter||(input.meter&&qualifications.length))throw new PaymentError(422,'INVALID_METER_AGREEMENT');
    if(new Set(qualifications.map(q=>q.id)).size!==qualifications.length)throw new PaymentError(422,'DUPLICATE_BILLING_CLAUSE');
    const document=input.source?bindAgreement(input.clause,qualifications,input.source):null;
    if(qualifications.some(q=>q.requiredAttachment && (!actor.operatorId || !document || !q.requiredAttachment.trim() || !q.text.includes(q.requiredAttachment))))
      throw new PaymentError(422,'ATTACHMENT_REQUIRES_NAMED_APPROVAL_AND_SOURCE');
    if(input.investigationProfile && !qualifications.length)throw new PaymentError(422,'CONDITIONAL_TERMS_REQUIRED');
    const terms={...(input.investigationProfile?{investigationProfile:input.investigationProfile}:{}),...(input.meter?{meter:input.meter}:{}),version:input.version,basis:input.basis,unitPrice:input.unitPrice,clause:input.clause,qualifications,effectiveFrom:instant(input.effectiveFrom),
      ...(document?{origin:agreementPointer(document)}:{})};
    const {rows:[existing]}=await c.query<BillingTerms>(`SELECT ${termFields} FROM supplier_billing_terms
      WHERE organization_id=$1 AND merchant_id=$2 AND version=$3`,[actor.organizationId,merchant,terms.version]);
    if (existing) {
      if (evidenceDigest(presentTerms(existing))!==evidenceDigest(terms)) throw new PaymentError(409,'BILLING_TERMS_IMMUTABLE');
      return {created:false,terms:presentTerms(existing)};
    }
    const overlapping=await c.query(`SELECT 1 FROM supplier_statements WHERE organization_id=$1 AND merchant_id=$2 AND period_end>$3
      UNION ALL SELECT 1 FROM supplier_billing_terms WHERE organization_id=$1 AND merchant_id=$2 AND effective_from>=$3 LIMIT 1`,
      [actor.organizationId,merchant,terms.effectiveFrom]);
    if (overlapping.rowCount) throw new PaymentError(409,'BILLING_TERMS_PERIOD_LOCKED');
    await c.query(`INSERT INTO supplier_billing_terms(organization_id,merchant_id,version,basis,unit_price,effective_from,clause,recorded_by,qualifications,source_document,meter,investigation_profile)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[actor.organizationId,merchant,terms.version,terms.basis,terms.unitPrice,terms.effectiveFrom,terms.clause,actor.operatorId,JSON.stringify(qualifications),document?JSON.stringify(document):null,input.meter?JSON.stringify(input.meter):null,input.investigationProfile??null]);
    return {created:true,terms};
  });
}

export async function recordAgreementAttachment(pool:Pool,actor:WorkItemActor,merchant:string,version:string,clauseId:string,input:AttachmentInput){
  requireFinance(actor);
  if(!actor.operatorId)throw new PaymentError(403,'NAMED_FINANCE_APPROVAL_REQUIRED');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'accept');
    await lockMerchant(c,actor.organizationId,merchant);
    const key=[actor.organizationId,merchant,version];
    const {rows:[terms]}=await c.query<BillingTerms>(`SELECT qualifications FROM supplier_billing_terms
      WHERE organization_id=$1 AND merchant_id=$2 AND version=$3`,key);
    const clause=terms?.qualifications?.find(q=>q.id===clauseId);
    if(!clause)throw new PaymentError(404,'BILLING_CLAUSE_NOT_FOUND');
    const document=bindAttachment(clause,input);
    const {rows:[prior]}=await c.query(`SELECT source_document AS document,operative_quote AS quote FROM supplier_agreement_attachments
      WHERE organization_id=$1 AND merchant_id=$2 AND version=$3 AND clause_id=$4`,[...key,clauseId]);
    if(prior){
      if(evidenceDigest(prior.document)!==evidenceDigest(document)||prior.quote!==input.quote)
        throw new PaymentError(409,'BILLING_ATTACHMENT_IMMUTABLE');
      return {created:false,sha256:document.sha256};
    }
    await c.query(`INSERT INTO supplier_agreement_attachments
      (organization_id,merchant_id,version,clause_id,reference,operative_quote,source_document,approved_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[...key,clauseId,input.reference,input.quote,JSON.stringify(document),actor.operatorId]);
    return {created:true,sha256:document.sha256};
  });
}

export type ServiceEvidenceInput={requestId:string;kind:EvidenceKind;revision:number;coverage:'complete'|'partial';
  sourceRef:string;observedAt:string;entries:string[]};
export async function recordServiceEvidence(pool:Pool,actor:WorkItemActor,merchant:string,body:ServiceEvidenceInput) {
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'collect-evidence');
    await lockMerchant(c,actor.organizationId,merchant);
    const {rows:[purchase]}=await c.query(`SELECT p.authorized_at ${ownership} WHERE ${belongs} AND p.request_id=$3`,[actor.organizationId,merchant,body.requestId]);
    if (!purchase) throw new PaymentError(404,'SUPPLIER_PURCHASE_NOT_FOUND');
    if (new Set(body.entries).size!==body.entries.length) throw new PaymentError(422,'DUPLICATE_SERVICE_EVENT');
    const observedAt=instant(body.observedAt);
    if (Date.parse(observedAt)>Date.now() || Date.parse(observedAt)<+purchase.authorized_at) throw new PaymentError(422,'INVALID_SERVICE_EVIDENCE_TIME');
    const entries=body.entries.slice().sort();
    const sourceDigest=evidenceDigest({...body,organizationId:actor.organizationId,merchant,observedAt,entries});
    const key=[actor.organizationId,merchant,body.requestId,body.kind];
    const {rows}=await c.query<{id:string;revision:number;sourceDigest:string;observedAt:Date}>(`SELECT id::text,revision,source_digest AS "sourceDigest",observed_at AS "observedAt" FROM supplier_service_evidence
      WHERE organization_id=$1 AND merchant_id=$2 AND request_id=$3 AND kind=$4 AND revision IN
      ($5,(SELECT max(revision) FROM supplier_service_evidence WHERE organization_id=$1 AND merchant_id=$2 AND request_id=$3 AND kind=$4))
      ORDER BY revision DESC`,[...key,body.revision]);
    const prior=rows.find(r=>r.revision===body.revision);
    if (prior) {
      if (prior.sourceDigest!==sourceDigest) throw new PaymentError(409,'SERVICE_EVIDENCE_IMMUTABLE');
      return {created:false,id:prior.id,sourceDigest};
    }
    if (body.revision!==(rows[0]?.revision ?? 0)+1 || (rows[0] && Date.parse(observedAt)<+rows[0].observedAt)) {
      throw new PaymentError(409,'SERVICE_EVIDENCE_REVISION_CONFLICT');
    }
    const {rows:[row]}=await c.query(`INSERT INTO supplier_service_evidence(organization_id,merchant_id,request_id,kind,
      revision,coverage,source_ref,source_digest,observed_at,entries,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id::text`,
      [...key,body.revision,body.coverage,body.sourceRef,sourceDigest,observedAt,JSON.stringify(entries),actor.operatorId]);
    return {created:true,id:row.id as string,sourceDigest};
  });
}

export async function recordQuantityMeter(pool:Pool,actor:WorkItemActor,merchant:string,input:MeterInput){
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'collect-evidence');await lockMerchant(c,actor.organizationId,merchant);
    const {rows:[p]}=await c.query(`SELECT p.authorized_at ${ownership} WHERE ${belongs} AND p.request_id=$3`,[actor.organizationId,merchant,input.requestId]);
    if(!p)throw new PaymentError(404,'SUPPLIER_PURCHASE_NOT_FOUND');
    const recorded=instant(input.observedAt);
    if(Date.parse(recorded)<+p.authorized_at||Date.parse(recorded)>Date.now())throw new PaymentError(422,'INVALID_METER_TIME');
    if(new Set(input.entries.map(e=>e.key)).size!==input.entries.length)throw new PaymentError(422,'DUPLICATE_METER_SEGMENT');
    const key=[actor.organizationId,merchant,input.requestId,input.party],digest=meterSourceDigest(actor.organizationId,merchant,input);
    const prior=await c.query(`SELECT id::text,revision,source_digest,observed_at FROM supplier_quantity_readings
      WHERE organization_id=$1 AND merchant_id=$2 AND request_id=$3 AND party=$4 AND revision>=$5 ORDER BY revision LIMIT 1`,[...key,input.revision]);
    if(prior.rows[0]?.revision===input.revision){
      if(prior.rows[0].source_digest!==digest)throw new PaymentError(409,'METER_REVISION_IMMUTABLE');
      return {created:false,id:prior.rows[0].id,sourceDigest:digest};
    }
    const {rows:[latest]}=await c.query(`SELECT revision,observed_at FROM supplier_quantity_readings WHERE organization_id=$1 AND merchant_id=$2
      AND request_id=$3 AND party=$4 ORDER BY revision DESC LIMIT 1`,key);
    if((latest?.revision??0)+1!==input.revision||(latest&&Date.parse(recorded)<+latest.observed_at))throw new PaymentError(409,'METER_REVISION_CONFLICT');
    const result=await c.query(`INSERT INTO supplier_quantity_readings(organization_id,merchant_id,request_id,party,unit,revision,source_ref,observed_at,coverage,entries,source_digest,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id::text`,
      [...key,input.unit,input.revision,input.sourceRef,recorded,input.coverage,JSON.stringify(canonicalMeterEntries(input.entries)),digest,actor.operatorId]);
    return {created:true,id:result.rows[0].id,sourceDigest:digest};
  });
}

async function sourceRows(c:PoolClient,org:string,s:Statement,includeMeters:boolean) {
  if(includeMeters){
    // Meter ingestion and review generation hold the same organization/merchant transaction lock.
    const {rows:[size]}=await c.query(`SELECT coalesce(sum(latest.segment_count),0)::int AS segments FROM (
      SELECT p.request_id ${ownership} WHERE ${belongs} AND p.authorized_at >= $3 AND p.authorized_at < $4
      ORDER BY p.request_id LIMIT 1001
    ) purchases JOIN LATERAL (
      SELECT DISTINCT ON (m.party) m.segment_count FROM supplier_quantity_readings m
      WHERE m.organization_id=$1 AND m.merchant_id=$2 AND m.request_id=purchases.request_id
      ORDER BY m.party,m.revision DESC
    ) latest ON true`,[org,s.merchantId,s.start,s.end]);
    if(size.segments>20_000)throw new PaymentError(422,'BILLING_METER_PERIOD_TOO_LARGE');
  }
  const {rows}=await c.query<BuyerPurchase>(`WITH lineage AS MATERIALIZED (
    SELECT id,revision FROM supplier_statements WHERE organization_id=$1 AND merchant_id=$2 AND reference=$7 AND revision<=$8
  ) SELECT p.request_id AS "requestId",p.task_id AS "taskId",p.authorized_at AS "authorizedAt",
    p.budget_status AS "budgetStatus",p.amount_units::text AS "authorizedAmount",j.amount::text AS paid,j.transfer_id AS "transferId",
    j.batch_hash AS "batchHash",CASE WHEN r.matches_purchase THEN j.amount::text END AS refunded,CASE WHEN r.matches_purchase THEN r.transaction_hash END AS "refundHash",
    CASE WHEN NOT r.matches_purchase THEN jsonb_build_object('observed',r.network,'expected',r.expected_network,'transactionHash',r.transaction_hash) END AS "refundNetworkConflict",
    p.delivery IS NOT NULL AS delivered,p.commitment_satisfied AS commitment,d.delivery IS NOT NULL AS "sellerStored",ds.status AS dispute,
    coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.kind) FROM (
      SELECT DISTINCT ON (kind) id::text,kind,revision,coverage,entries,source_ref AS "sourceRef",source_digest AS "sourceDigest",observed_at AS "observedAt",
        recorded_by AS "recordedBy",created_at AS "recordedAt"
      FROM supplier_service_evidence WHERE organization_id=$1 AND merchant_id=$2 AND request_id=p.request_id ORDER BY kind,revision DESC
    ) e),'[]'::jsonb) AS evidence,
    coalesce((SELECT jsonb_agg((to_jsonb(q)-'originId') || CASE WHEN q."originId"<>$5::text
      THEN jsonb_build_object('sourceStatementId',q."originId") ELSE '{}'::jsonb END ORDER BY q.kind,q.party) FROM (
      SELECT DISTINCT ON (r.kind,r.party) r.id::text,r.kind,r.party,r.revision,r.coverage,source_ref AS "sourceRef",source_digest AS "sourceDigest",
        observed_at AS "observedAt",document,recorded_by AS "recordedBy",recorded_at AS "recordedAt",r.statement_id::text AS "originId"
        FROM supplier_party_replies r JOIN lineage l ON l.id=r.statement_id WHERE r.request_id=p.request_id
        AND (r.statement_id=$5::bigint OR r.kind IN ('plan-configuration','provider-price','dedup-retention'))
        ORDER BY r.kind,r.party,l.revision DESC,r.revision DESC
    ) q),'[]'::jsonb) AS "partyReplies",
    coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.party) FROM (
      SELECT DISTINCT ON(party) id::text,request_id AS "requestId",party,unit,revision,coverage,source_ref AS "sourceRef",observed_at AS "observedAt",
        entries,source_digest AS "sourceDigest",recorded_by AS "recordedBy",recorded_at AS "recordedAt"
      FROM supplier_quantity_readings WHERE $6 AND organization_id=$1 AND merchant_id=$2 AND request_id=p.request_id ORDER BY party,revision DESC
    ) m),'[]'::jsonb) AS meters
    ${ownership} LEFT JOIN gateway_payment_journal j ON j.request_id=p.request_id
    LEFT JOIN gateway_purchase_refund_evidence r ON r.request_id=p.request_id
    LEFT JOIN gateway_demo_deliveries d ON (d.request_id,d.nonce)=(p.request_id,p.nonce)
    LEFT JOIN gateway_delivery_disputes ds ON ds.request_id=p.request_id
    WHERE ${belongs} AND p.authorized_at >= $3 AND p.authorized_at < $4 ORDER BY p.request_id LIMIT 1001`,[org,s.merchantId,s.start,s.end,s.id,includeMeters,s.reference,s.revision]);
  if (rows.length>1000) throw new PaymentError(422,'BILLING_PERIOD_TOO_LARGE');
  return rows.map(({partyReplies,meters,refundNetworkConflict,...purchase})=>({...purchase,...(meters?.length?{meters}:{}),...(partyReplies?.length?{partyReplies}:{}),...(refundNetworkConflict?{refundNetworkConflict}:{})}));
}

async function currentReport(c:PoolClient,actor:WorkItemActor,s:Statement) {
  const {rows:[terms]}=await c.query<BillingTerms>(`SELECT ${termFields} FROM supplier_billing_terms WHERE organization_id=$1 AND merchant_id=$2 AND version=$3`,
    [actor.organizationId,s.merchantId,s.version]);
  if (!terms) throw new PaymentError(409,'BILLING_TERMS_MISSING');
  const approved=presentTerms(terms);
  if(approved.qualifications?.some(q=>q.requiredAttachment)){
    const {rows}=await c.query<ApprovedAttachment&{clauseId:string}>(`SELECT clause_id AS "clauseId",reference,operative_quote AS quote,
      source_document AS document,approved_by AS "approvedBy",approved_at AS "approvedAt" FROM supplier_agreement_attachments
      WHERE organization_id=$1 AND merchant_id=$2 AND version=$3 ORDER BY clause_id`,[actor.organizationId,s.merchantId,s.version]);
    if(rows.length)approved.attachments=Object.fromEntries(rows.map(({clauseId,...item})=>[clauseId,item]));
  }
  const report=reconcileUsage(approved,s.lines,await sourceRows(c,actor.organizationId,s,terms.basis==='metered-usage'||Boolean(terms.qualifications?.length)));
  if(s.revision===1)return {report,evidenceHash:evidenceDigest({statement:s.contentHash,report})};
  const {rows:ancestors}=await c.query(`SELECT id::text,revision,content_hash AS "contentHash" FROM supplier_statements
    WHERE organization_id=$1 AND merchant_id=$2 AND reference=$3 AND revision<$4 ORDER BY revision`,
    [actor.organizationId,s.merchantId,s.reference,s.revision]);
  const captured={...report,statementHistory:{revision:s.revision,supersedesId:s.supersedesId,reason:s.correctionReason,ancestors}};
  return {report:captured,evidenceHash:evidenceDigest({statement:s.contentHash,report:captured})};
}
async function persistReview(c:PoolClient,actor:WorkItemActor,s:Statement) {
  const value=await currentReport(c,actor,s);
  const args=[s.id,value.evidenceHash];
  const {rows:[previous]}=await c.query<Review>(`SELECT ${reviewFields} FROM supplier_statement_reviews WHERE statement_id=$1 AND evidence_hash=$2`,args);
  const row=previous ?? (await c.query<Review>(`INSERT INTO supplier_statement_reviews(statement_id,evidence_hash,report,recorded_by) VALUES($1,$2,$3,$4)
    RETURNING ${reviewFields}`,[...args,JSON.stringify(value.report),actor.operatorId])).rows[0]!;
  await c.query(`INSERT INTO supplier_review_captures(statement_id,review_id,captured_by)
    SELECT $1,$2,$3 WHERE (SELECT review_id FROM supplier_review_captures WHERE statement_id=$1 ORDER BY id DESC LIMIT 1) IS DISTINCT FROM $2::bigint`,
    [s.id,row.id,actor.operatorId]);
  return row;
}
export async function importStatement(pool:Pool,actor:WorkItemActor,merchant:string,input:StatementInput) {
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'open'); await lockMerchant(c,actor.organizationId,merchant);
    await requireMerchant(c,actor.organizationId,merchant);
    const start=instant(input.start),end=instant(input.end);
    if (end<=start || Date.parse(end)-Date.parse(start)>93*86400000) throw new PaymentError(422,'INVALID_BILLING_PERIOD');
    if (new Set(input.lines.map(l=>l.lineId)).size!==input.lines.length) throw new PaymentError(422,'DUPLICATE_STATEMENT_LINE');
    const lines=input.lines.slice().sort((a,b)=>a.lineId.localeCompare(b.lineId,'en'));
    const parentId=input.supersedesId,reason=input.correctionReason?.trim();
    if(Boolean(parentId)!==Boolean(reason))throw new PaymentError(422,'STATEMENT_CORRECTION_REASON_REQUIRED');
    let revision=1;
    if(parentId){
      requireFinance(actor);
      if(!actor.operatorId)throw new PaymentError(403,'NAMED_FINANCE_REQUIRED');
      await authorizeWorkItemWrite(c,actor,'accept');
      const parent=await findStatement(c,actor,parentId);
      if(parent.merchantId!==merchant)throw new PaymentError(404,'STATEMENT_NOT_FOUND');
      if(parent.reference!==input.reference || instant(parent.start)!==start || instant(parent.end)!==end || parent.version!==input.version)
        throw new PaymentError(409,'STATEMENT_CORRECTION_SCOPE_CONFLICT');
      if(evidenceDigest(parent.lines)===evidenceDigest(lines))throw new PaymentError(422,'STATEMENT_CORRECTION_UNCHANGED');
      revision=parent.revision+1;
    }
    const contentHash=evidenceDigest({reference:input.reference,version:input.version,start,end,lines,merchant,org:actor.organizationId,
      ...(parentId?{supersedesId:parentId,correctionReason:reason}:{})});
    const {rows:[previous]}=await c.query<Statement>(`SELECT ${statementFields} FROM supplier_statements
      WHERE organization_id=$1 AND merchant_id=$2 AND reference=$3 AND revision=$4`,[actor.organizationId,merchant,input.reference,revision]);
    if (previous) {
      if (previous.contentHash!==contentHash) throw new PaymentError(409,'STATEMENT_CONTENT_CONFLICT');
      const {rows:[review]}=await c.query<Review>(`SELECT ${reviewFields} FROM supplier_statement_reviews WHERE statement_id=$1 ORDER BY id ASC LIMIT 1`,[previous.id]);
      return {id:previous.id,revision:previous.revision,created:false,review:review!};
    }
    const {rows:versions}=await c.query(`SELECT version,effective_from FROM supplier_billing_terms WHERE organization_id=$1 AND merchant_id=$2
      AND effective_from<$3 ORDER BY effective_from DESC LIMIT 1`,[actor.organizationId,merchant,end]);
    if (!versions[0] || versions[0].version!==input.version || +versions[0].effective_from>Date.parse(start)) throw new PaymentError(422,'TERMS_DO_NOT_COVER_PERIOD');
    if(!parentId){
      const overlap=await c.query(`SELECT 1 FROM supplier_statements WHERE organization_id=$1 AND merchant_id=$2 AND period_start<$4 AND period_end>$3 LIMIT 1`,
        [actor.organizationId,merchant,start,end]);
      if(overlap.rowCount)throw new PaymentError(409,'OVERLAPPING_STATEMENT_PERIOD');
    }
    const {rows:[s]}=await c.query<Statement>(`INSERT INTO supplier_statements(organization_id,merchant_id,reference,period_start,period_end,version,content_hash,lines,imported_by,revision,supersedes_id,correction_reason)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${statementFields}`,
      [actor.organizationId,merchant,input.reference,start,end,input.version,contentHash,JSON.stringify(lines),actor.operatorId,revision,parentId??null,reason??null]);
    const review=await persistReview(c,actor,s!);
    if(parentId)await carryOpenFeeCases(c,actor,parentId,s!.id,review,reason!);
    return {id:s!.id,revision,created:true,review};
  });
}

// A correction changes the amount under review. A surviving dispute still needs a finance decision.
async function carryOpenFeeCases(c:PoolClient,actor:WorkItemActor,parentId:string,replacementId:string,review:Review,reason:string) {
  const remaining=review.report.items.map(item=>item.requestId);
  await c.query(`WITH removed AS (
    UPDATE supplier_fee_cases SET awaiting_correction_review=true,version=version+1
    WHERE statement_id=$1 AND status='open' AND NOT awaiting_correction_review AND NOT (request_id=ANY($2::uuid[]))
    RETURNING id,version
  ) INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id)
    SELECT id,version,'line-removed',$3,$4,$5,$6 FROM removed`,
    [parentId,remaining,'Disputed request omitted from corrected statement '+replacementId+'. '+reason,actor.role,actor.operatorId,review.id]);
  const {rows:closed}=await c.query<{id:string;requestId:string}>(`UPDATE supplier_fee_cases SET status='resolved',version=version+1
    WHERE statement_id=$1 AND status='open' AND NOT awaiting_correction_review RETURNING id::text,request_id AS "requestId"`,[parentId]);
  // A later invoice can reinstate a charge after finance acknowledged its removal.
  // Reopen the financial question on the new invoice while retaining the named closure.
  const {rows:reinstated}=await c.query<{id:string}>(`SELECT DISTINCT ON (c.request_id) c.id::text FROM supplier_fee_cases c
    JOIN supplier_statements original ON original.id=c.statement_id
    JOIN supplier_statements parent ON parent.id=$1 AND (original.organization_id,original.merchant_id,original.reference)=
      (parent.organization_id,parent.merchant_id,parent.reference) AND original.revision<=parent.revision
    JOIN supplier_fee_case_events e ON e.case_id=c.id AND e.version=c.version AND e.action='acknowledge-correction'
    JOIN supplier_statement_reviews r ON r.id=e.review_id
    WHERE c.organization_id=$2 AND c.status='resolved' AND c.request_id=ANY($3::uuid[]) AND NOT(c.request_id=ANY($4::uuid[]))
      AND NOT (r.report->'items' @> jsonb_build_array(jsonb_build_object('requestId',c.request_id::text)))
      AND NOT (parent.lines @> jsonb_build_array(jsonb_build_object('requestId',c.request_id::text)))
      AND NOT EXISTS(SELECT 1 FROM supplier_fee_cases next WHERE next.supersedes_case_id=c.id)
    ORDER BY c.request_id,original.revision DESC,c.id DESC`,
    [parentId,actor.organizationId,review.report.items.filter(i=>i.invoice.length).map(i=>i.requestId),closed.map(row=>row.requestId)]);
  const closedIds=closed.map(row=>row.id),reinstateIds=reinstated.map(row=>row.id);
  const ids=[...closedIds,...reinstateIds];
  if(!ids.length)return;
  await c.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id)
    SELECT c.id,c.version,'statement-corrected',$2,$3,$4,
      (SELECT review_id FROM supplier_review_captures WHERE statement_id=$5 ORDER BY id DESC LIMIT 1)
    FROM supplier_fee_cases c WHERE c.id=ANY($1::bigint[])`,
    [closedIds,'Replaced by statement '+replacementId+'. '+reason,actor.role,actor.operatorId,parentId]);
  await c.query(`INSERT INTO supplier_statement_decisions(review_id,request_id,action,reason,role)
    SELECT $1,c.request_id,'escalate',CASE WHEN c.id=ANY($3::bigint[])
      THEN 'The supplier reinstated the charge previously withdrawn in case '||c.id||'. Review the new charge.'
      ELSE 'Continue the unresolved dispute from case '||c.id||' on the corrected statement.' END,'system'
    FROM supplier_fee_cases c WHERE c.id=ANY($2::bigint[])`,
    [review.id,ids,reinstateIds]);
  await c.query(`INSERT INTO supplier_fee_cases(decision_id,statement_id,organization_id,request_id,supersedes_case_id,
      priority,review_due_at,assignee_id)
    SELECT d.id,$1,c.organization_id,c.request_id,c.id,c.priority,c.review_due_at,
      (SELECT operator_id FROM work_item_operators o WHERE o.operator_id=c.assignee_id AND o.organization_id=c.organization_id
        AND role='finance' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp())
        AND permissions && ARRAY['accept','follow-up'] FOR SHARE)
    FROM supplier_fee_cases c JOIN supplier_statement_decisions d ON d.review_id=$2 AND d.request_id=c.request_id AND d.action='escalate'
    WHERE c.id=ANY($3::bigint[])`,[replacementId,review.id,ids]);
  await c.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,review_id)
    SELECT c.id,1,'carried-forward',d.reason,'system',$2 FROM supplier_fee_cases c
    JOIN supplier_statement_decisions d ON d.id=c.decision_id WHERE c.statement_id=$1 AND c.supersedes_case_id IS NOT NULL`,[replacementId,review.id]);
}

async function findStatement(c:PoolClient,actor:WorkItemActor,id:string) {
  const {rows:[s]}=await c.query<Statement>(`SELECT ${statementFields} FROM supplier_statements WHERE id=$1 AND organization_id=$2`,[id,actor.organizationId]);
  if (!s) throw new PaymentError(404,'STATEMENT_NOT_FOUND');
  return s;
}
async function requireEffectiveStatement(c:PoolClient,id:string) {
  if((await c.query('SELECT 1 FROM supplier_statements WHERE supersedes_id=$1',[id])).rowCount)
    throw new PaymentError(409,'STATEMENT_SUPERSEDED');
}
export async function refreshStatement(pool:Pool,actor:WorkItemActor,id:string) {
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'collect-evidence'); const s=await findStatement(c,actor,id);
    await lockMerchant(c,actor.organizationId,s.merchantId); await requireEffectiveStatement(c,id); return persistReview(c,actor,s);
  });
}
export async function readStatement(pool:Pool,actor:WorkItemActor,id:string,reviewId?:string) {
  requireWorkItemPermission(actor,'read');
  return transaction(pool,async c=>{
    const statement=await findStatement(c,actor,id);
    const {rows:[review]}=await c.query<Review>(`SELECT ${reviewFields} FROM supplier_statement_reviews WHERE statement_id=$1
      AND id=coalesce($2::bigint,(SELECT review_id FROM supplier_review_captures WHERE statement_id=$1 ORDER BY id DESC LIMIT 1))`,[id,reviewId ?? null]);
    if (!review) throw new PaymentError(404,'STATEMENT_REVIEW_NOT_FOUND');
    const {rows:decisions}=await c.query(`SELECT id::text,request_id AS "requestId",action,reason,role,operator_id AS "operatorId",created_at AS "createdAt"
      FROM supplier_statement_decisions WHERE review_id=$1 ORDER BY id`,[review.id]);
    const {rows:captures}=await c.query(`SELECT id::text,review_id::text AS "reviewId",captured_by AS "operatorId",captured_at AS "capturedAt"
      FROM supplier_review_captures WHERE statement_id=$1 ORDER BY id DESC LIMIT 50`,[id]);
    const {rows:[next]}=await c.query('SELECT id::text FROM supplier_statements WHERE supersedes_id=$1',[id]);
    return {statement,review,decisions,captures,replacedById:next?.id??null};
  });
}
export async function listStatements(pool:Pool,actor:WorkItemActor,before?:string) {
  requireWorkItemPermission(actor,'read');
  const {rows}=await pool.query(`SELECT s.id::text,s.merchant_id AS "merchantId",s.reference,s.period_start AS start,s.period_end AS end,
    s.version,s.revision,v.id::text AS "reviewId",v.report->'totals' AS totals FROM supplier_statements s
    JOIN LATERAL (SELECT review_id FROM supplier_review_captures WHERE statement_id=s.id ORDER BY id DESC LIMIT 1) latest ON true
    JOIN supplier_statement_reviews v ON v.id=latest.review_id
    WHERE s.organization_id=$1 AND NOT EXISTS(SELECT 1 FROM supplier_statements newer WHERE newer.supersedes_id=s.id)
    AND ($2::bigint IS NULL OR s.id<$2) ORDER BY s.id DESC LIMIT 51`,[actor.organizationId,before ?? null]);
  const items=rows.slice(0,50);return {items,nextBefore:rows.length>50?items.at(-1)!.id:null};
}
export async function recordFeeDecision(pool:Pool,actor:WorkItemActor,id:string,reviewId:string,requestId:string,
  action:'accept'|'inquire'|'escalate',reason:string) {
  if (action==='accept') requireFinance(actor);
  if (!reason.trim()) throw new PaymentError(422,'DECISION_REASON_REQUIRED');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,action==='inquire'?'follow-up':action);
    const s=await findStatement(c,actor,id); await lockMerchant(c,actor.organizationId,s.merchantId);
    const {rows:[review]}=await c.query<Review>(`SELECT ${reviewFields} FROM supplier_statement_reviews WHERE statement_id=$1 AND id=$2`,[id,reviewId]);
    if (!review || !review.report.items.some(i=>i.requestId===requestId)) throw new PaymentError(404,'BILLING_ITEM_NOT_FOUND');
    const {rows:[prior]}=await c.query(`SELECT id::text,reason FROM supplier_statement_decisions WHERE review_id=$1 AND request_id=$2 AND action=$3`,[reviewId,requestId,action]);
    if (prior) {
      if (prior.reason!==reason.trim()) throw new PaymentError(409,'BILLING_DECISION_CONFLICT');
      if(action==='escalate'){
        const {rows:[feeCase]}=await c.query('SELECT id::text FROM supplier_fee_cases WHERE statement_id=$1 AND request_id=$2',[id,requestId]);
        return {id:prior.id as string,created:false,caseId:feeCase?.id as string|undefined};
      }
      return {id:prior.id as string,created:false};
    }
    await requireEffectiveStatement(c,id);
    const final=await c.query("SELECT 1 FROM supplier_statement_decisions WHERE review_id=$1 AND request_id=$2 AND action='accept'",[reviewId,requestId]);
    if(final.rowCount)throw new PaymentError(409,'BILLING_REVIEW_ALREADY_ACCEPTED');
    if ((await currentReport(c,actor,s)).evidenceHash!==review.evidenceHash) throw new PaymentError(409,'REFRESH_BILLING_EVIDENCE');
    const {rows:[record]}=await c.query(`INSERT INTO supplier_statement_decisions(review_id,request_id,action,reason,operator_id,role)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text`,[reviewId,requestId,action,reason.trim(),actor.operatorId,actor.role]);
    if(action==='escalate'){
      const {rows:[previous]}=await c.query('SELECT id,version,status FROM supplier_fee_cases WHERE statement_id=$1 AND request_id=$2 FOR UPDATE',[id,requestId]);
      const {rows:[feeCase]}=await c.query(`INSERT INTO supplier_fee_cases(decision_id,statement_id,organization_id,request_id)
        VALUES($1,$2,$3,$4) ON CONFLICT(statement_id,request_id) DO UPDATE SET status='open',version=supplier_fee_cases.version+1,
        assignee_id=CASE WHEN supplier_fee_cases.status='resolved' THEN NULL ELSE supplier_fee_cases.assignee_id END,
        review_due_at=CASE WHEN supplier_fee_cases.status='resolved' THEN now()+interval '24 hours' ELSE supplier_fee_cases.review_due_at END RETURNING id::text,version`,[record.id,id,actor.organizationId,requestId]);
      await c.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [feeCase.id,feeCase.version,previous?(previous.status==='resolved'?'reopened':'follow-up'):'opened',reason.trim(),actor.role,actor.operatorId,reviewId]);
      return {id:record.id as string,created:true,caseId:feeCase.id as string};
    }
    return {id:record.id as string,created:true};
  });
}

export async function requireCurrentStatementReview(c:PoolClient,actor:WorkItemActor,id:string,reviewId:string) {
  const statement=await findStatement(c,actor,id);
  await requireEffectiveStatement(c,id);
  const current=await currentReport(c,actor,statement);
  if(!(await c.query('SELECT 1 FROM supplier_statement_reviews WHERE id=$1 AND statement_id=$2 AND evidence_hash=$3',
    [reviewId,id,current.evidenceHash])).rowCount)throw new PaymentError(409,'REFRESH_BILLING_EVIDENCE');
}

const replyFields='id::text,kind,party,revision,coverage,source_ref AS "sourceRef",source_digest AS "sourceDigest",observed_at AS "observedAt",document,recorded_by AS "recordedBy",recorded_at AS "recordedAt"';
async function requireReplySubject(c:PoolClient,actor:WorkItemActor,s:Statement,requestId:string) {
  const {rows:[purchase]}=await c.query(`SELECT p.authorized_at ${ownership} WHERE ${belongs} AND p.request_id=$3 AND p.authorized_at >= $4 AND p.authorized_at < $5`,
    [actor.organizationId,s.merchantId,requestId,s.start,s.end]);
  if(!purchase)throw new PaymentError(404,'SUPPLIER_PURCHASE_NOT_FOUND');
  return {requestId,authorizedAt:purchase.authorized_at as Date};
}
export async function recordPartyReply(pool:Pool,actor:WorkItemActor,id:string,requestId:string,kind:ReplyKind,body:PartyReplyInput){
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'collect-evidence');
    const s=await findStatement(c,actor,id);await lockMerchant(c,actor.organizationId,s.merchantId);const subject=await requireReplySubject(c,actor,s,requestId);
    const observedAt=instant(body.observedAt);
    if(Date.parse(observedAt)<Date.parse(s.start)||Date.parse(observedAt)>Date.now()+60000)throw new PaymentError(422,'INVALID_PARTY_REPLY_TIME');
    const document=normalizePartyDocument(kind,body.document,observedAt,subject);
    const content=evidenceDigest({statement:id,requestId,kind,...body,document,observedAt});
    const key=[id,requestId,kind,body.party];
    const {rows:[prior]}=await c.query(`SELECT ${replyFields} FROM supplier_party_replies WHERE statement_id=$1 AND request_id=$2 AND kind=$3 AND party=$4 AND revision=$5`,
      [...key,body.revision]);
    if(prior){
      if(prior.sourceDigest!==content)throw new PaymentError(409,'PARTY_REPLY_IMMUTABLE');
      return {created:false,reply:prior};
    }
    await requireEffectiveStatement(c,id);
    const {rows:[latest]}=await c.query('SELECT revision,observed_at FROM supplier_party_replies WHERE statement_id=$1 AND request_id=$2 AND kind=$3 AND party=$4 ORDER BY revision DESC LIMIT 1',key);
    if(body.revision!==(latest?.revision??0)+1||(latest&&Date.parse(observedAt)<+latest.observed_at))throw new PaymentError(409,'PARTY_REPLY_VERSION_CONFLICT');
    if (!latest && s.revision>1 && ['plan-configuration','provider-price','dedup-retention'].includes(kind)) {
      const {rows:[previous]}=await c.query(`SELECT r.observed_at FROM supplier_party_replies r
        JOIN supplier_statements parent ON parent.id=r.statement_id
        WHERE parent.organization_id=$1 AND parent.merchant_id=$2 AND parent.reference=$3 AND parent.revision<$4
          AND r.request_id=$5 AND r.kind=$6 AND r.party=$7
        ORDER BY parent.revision DESC,r.revision DESC LIMIT 1`,[actor.organizationId,s.merchantId,s.reference,s.revision,requestId,kind,body.party]);
      if (previous && Date.parse(observedAt)<+previous.observed_at) throw new PaymentError(409,'PARTY_REPLY_PRECEDES_INHERITED_SOURCE');
    }
    const {rows:[reply]}=await c.query(`INSERT INTO supplier_party_replies(statement_id,request_id,kind,party,revision,coverage,source_ref,observed_at,document,source_digest,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${replyFields}`,
      [...key,body.revision,body.coverage,body.sourceRef,observedAt,JSON.stringify(document),content,actor.operatorId]);
    return {created:true,reply};
  });
}
export async function partyReplyHistory(pool:Pool,actor:WorkItemActor,id:string,requestId:string,before?:string){
  requireWorkItemPermission(actor,'read');
  return transaction(pool,async c=>{
    const s=await findStatement(c,actor,id);await requireReplySubject(c,actor,s,requestId);
    const {rows}=await c.query(`SELECT ${replyFields},statement_id::text AS "sourceStatementId"
      FROM supplier_party_replies r WHERE request_id=$2 AND ($3::bigint IS NULL OR id<$3)
      AND (statement_id=$1 OR kind IN ('plan-configuration','provider-price','dedup-retention'))
      AND EXISTS(SELECT 1 FROM supplier_statements source WHERE source.id=r.statement_id
        AND source.organization_id=$4 AND source.merchant_id=$5 AND source.reference=$6 AND source.revision<=$7)
      ORDER BY r.id DESC LIMIT 26`,[id,requestId,before??null,actor.organizationId,s.merchantId,s.reference,s.revision]);
    return {items:rows.slice(0,25),nextBefore:rows.length>25?rows[24].id:null};
  });
}

export async function originalAgreement(pool:Pool,actor:WorkItemActor,merchant:string,version:string) {
  requireWorkItemPermission(actor,'read');
  const {rows:[row]}=await pool.query(`SELECT version,source_document AS document,recorded_by AS "approvedBy",created_at AS "approvedAt"
    FROM supplier_billing_terms WHERE organization_id=$1 AND merchant_id=$2 AND version=$3`,[actor.organizationId,merchant,version]);
  if(!row)throw new PaymentError(404,'BILLING_AGREEMENT_NOT_FOUND');
  return {...row,sourceKind:row.document?'finance-imported-original':'finance-entered-terms'};
}
