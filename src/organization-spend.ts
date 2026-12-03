import type {Pool} from 'pg';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {transaction} from './db.js';
import {PaymentError} from './payments.js';
import {requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';

type SpendInput={from:string;until:string;network?:'arcTestnet'|'arc'};
type ReplayRow={requestId:string;agentId:string|null;taskId:string|null;day:string;authorizedAt:string|Date;amount:string;
  budgetStatus:string|null;delivered:boolean;commitment:boolean|null;postedAmount:string|null};

function period(input:SpendInput) {
  const {from,until}=input;
  const f=Date.parse(from+'T00:00:00Z'),u=Date.parse(until+'T00:00:00Z');
  if (!Number.isFinite(f)||!Number.isFinite(u)||new Date(f).toISOString().slice(0,10)!==from||new Date(u).toISOString().slice(0,10)!==until||
    u<=f||u-f>93*86400000) throw new PaymentError(422,'INVALID_SPEND_DATE_RANGE');
  return [new Date(f).toISOString(),new Date(u).toISOString()];
}
const scoped=`FROM gateway_demo_purchases p JOIN work_item_purchase_organizations o ON o.request_id=p.request_id
  LEFT JOIN research_tasks t ON t.id=p.task_id LEFT JOIN gateway_task_grants g ON g.task_id=p.task_id
  LEFT JOIN gateway_merchants m ON m.id=g.merchant_id LEFT JOIN gateway_merchants recorded ON recorded.id=p.merchant_id`;
const vendor=`CASE WHEN p.merchant_id IS NOT NULL THEN CASE WHEN recorded.network=p.network THEN p.merchant_id END WHEN lower(p.recipient)=lower(g.recipient) AND p.network=g.network AND m.network=p.network
  AND strpos(p.endpoint,g.origin||'/')=1 THEN g.merchant_id END`;

export async function organizationSpend(pool:Pool,actor:WorkItemActor,input:SpendInput) {
  requireWorkItemPermission(actor,'read');const times=period(input),network=input.network??'arcTestnet',args=[actor.organizationId,...times,network];
  return transaction(pool,async client=>{
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  // Cash events use posting time. A refund in April can belong to a March purchase.
  const {rows}=await client.query(`WITH entries AS (
    SELECT t.agent_id,p.task_id,${vendor} AS merchant_id,'ordered' AS kind,p.amount_units AS amount,
      p.delivery IS NOT NULL AND p.commitment_satisfied IS TRUE AS received,p.budget_status='reserved' AS held
      ${scoped} WHERE o.organization_id=$1 AND p.network=$4 AND p.authorized_at >= $2 AND p.authorized_at < $3
    UNION ALL SELECT t.agent_id,p.task_id,${vendor},'paid',j.amount,false,false ${scoped}
      JOIN gateway_payment_journal j ON j.request_id=p.request_id WHERE o.organization_id=$1 AND p.network=$4 AND j.posted_at >= $2 AND j.posted_at < $3
    UNION ALL SELECT t.agent_id,p.task_id,${vendor},'refund',j.amount,false,false ${scoped}
      JOIN gateway_purchase_refund_evidence r ON r.request_id=p.request_id JOIN gateway_payment_journal j ON j.request_id=r.request_id
      WHERE o.organization_id=$1 AND p.network=$4 AND r.matches_purchase AND r.posted_at >= $2 AND r.posted_at < $3)
    SELECT agent_id AS "agentId",task_id AS "taskId",merchant_id AS "merchantId",
      count(*) FILTER (WHERE kind='ordered')::int AS "orders",count(*) FILTER (WHERE received)::int AS "verifiedDeliveries",
      coalesce(sum(amount) FILTER(WHERE held),0)::text AS "stillReserved",
      coalesce(sum(amount) FILTER(WHERE kind='paid'),0)::text AS "posted",
      coalesce(sum(amount) FILTER(WHERE kind='refund'),0)::text AS "refunded"
      FROM entries GROUP BY agent_id,task_id,merchant_id ORDER BY agent_id,task_id,merchant_id LIMIT 1001`,args);
  if(rows.length>1000)throw new PaymentError(422,'SPEND_REPORT_TOO_LARGE');
  const {rows:bills}=await client.query(`SELECT s.id::text,s.reference,s.merchant_id AS "merchantId",v.id::text AS "reviewId",s.period_start AS "periodStart",s.period_end AS "periodEnd",
    CASE WHEN s.period_start >= $2 AND s.period_end <= $3 THEN 'contained' ELSE 'overlap' END AS "windowCoverage",
    v.report->'totals'->>'billed' AS billed,count(*) FILTER(WHERE i IS NOT NULL AND (i->>'status' IS DISTINCT FROM 'matched' OR EXISTS (SELECT 1 FROM supplier_fee_cases c WHERE c.statement_id=s.id AND c.request_id=(i->>'requestId')::uuid AND c.status='open'))
      AND NOT EXISTS (SELECT 1 FROM supplier_statement_decisions d WHERE d.review_id=v.id AND d.request_id=(i->>'requestId')::uuid AND d.action='accept'))::int AS "unresolvedGroups"
    FROM supplier_statements s JOIN gateway_merchants billed_merchant ON billed_merchant.id=s.merchant_id AND billed_merchant.network=$4 JOIN LATERAL (SELECT review_id FROM supplier_review_captures WHERE statement_id=s.id ORDER BY id DESC LIMIT 1) latest ON true
    JOIN supplier_statement_reviews v ON v.id=latest.review_id
    LEFT JOIN LATERAL jsonb_array_elements(v.report->'items') i ON true
    WHERE s.organization_id=$1 AND s.period_start < $3 AND s.period_end > $2
      AND NOT EXISTS(SELECT 1 FROM supplier_statements newer WHERE newer.supersedes_id=s.id)
    GROUP BY s.id,v.id,v.report->'totals'->>'billed' ORDER BY s.id DESC LIMIT 1001`,args);
  if(bills.length>1000) throw new PaymentError(422,'SPEND_REPORT_TOO_LARGE');
  const {rows:exceptions}=await client.query(`SELECT r.request_id AS "requestId",r.network AS "observedNetwork",r.expected_network AS "expectedNetwork",
    r.transaction_hash AS "transactionHash",r.posted_at AS "postedAt",count(*) OVER()::int AS total
    FROM gateway_purchase_refund_evidence r JOIN work_item_purchase_organizations o ON o.request_id=r.request_id
    WHERE o.organization_id=$1 AND r.posted_at >= $2 AND r.posted_at < $3 AND r.purchase_network=$4 AND NOT r.matches_purchase
    ORDER BY r.posted_at DESC,r.request_id DESC LIMIT 25`,args);
  const refundNetworkConflicts={count:exceptions[0]?.total??0,latest:exceptions.map(({total,...r})=>r)};
  const totals=rows.reduce((a,r)=>({posted:a.posted+BigInt(r.posted),refunded:a.refunded+BigInt(r.refunded),
    stillReserved:a.stillReserved+BigInt(r.stillReserved),orders:a.orders+r.orders,verifiedDeliveries:a.verifiedDeliveries+r.verifiedDeliveries}),
    {posted:0n,refunded:0n,stillReserved:0n,orders:0,verifiedDeliveries:0});
  return {organizationId:actor.organizationId,network,from:input.from,until:input.until,timezone:'UTC',unit:'atomic-USDC',refundNetworkConflicts,totals:{
    posted:String(totals.posted),refunded:String(totals.refunded),netPosted:String(totals.posted-totals.refunded),
    stillReserved:String(totals.stillReserved),orders:totals.orders,verifiedDeliveries:totals.verifiedDeliveries,
    unresolvedBillGroups:bills.reduce((s,b)=>s+b.unresolvedGroups,0)},groups:rows.map(r=>({...r,netPosted:String(BigInt(r.posted)-BigInt(r.refunded))})),bills};
  });
}

export function replayDailyCap(rows:ReplayRow[],cap:string) {
  const limit=BigInt(cap);let used=0n,day='',blocked=0n,impactedDelivered=0;
  // Stable tie-break applies only to this counterfactual. No new budgets or signatures are written.
  const output=rows.map(row=>{
    if(day!==row.day){used=0n;day=row.day;}
    const before=used,amount=BigInt(row.amount),allowed=used+amount<=limit;
    if(allowed)used+=amount;
    else {blocked+=amount;if(row.delivered&&row.commitment===true)impactedDelivered++;}
    return {...row,allowed,usedBefore:String(before),usedAfter:String(used),reason:allowed?'within-daily-cap':'daily-cap-exceeded'};
  });
  return {policy:'gross-authorizations-per-merchant-per-utc-day',dailyCap:cap,attempted:rows.length,
    blocked:output.filter(r=>!r.allowed).length,blockedAmount:String(blocked),impactedVerifiedDeliveries:impactedDelivered,rows:output};
}
export async function previewSupplierPolicy(pool:Pool,actor:WorkItemActor,merchant:string,input:SpendInput & {dailyCap:string}) {
  requireWorkItemPermission(actor,'read');
  const times=period(input),network=input.network??'arcTestnet';
  if(!/^(0|[1-9][0-9]{0,27})$/.test(input.dailyCap))throw new PaymentError(422,'INVALID_DAILY_CAP');
  const {rows}=await pool.query<ReplayRow>(`SELECT p.request_id AS "requestId",t.agent_id AS "agentId",p.task_id AS "taskId",
    (p.authorized_at AT TIME ZONE 'UTC')::date::text AS day,p.authorized_at AS "authorizedAt",p.amount_units::text AS amount,
    p.budget_status AS "budgetStatus",p.delivery IS NOT NULL AS delivered,p.commitment_satisfied AS commitment,j.amount::text AS "postedAmount"
    ${scoped} LEFT JOIN gateway_payment_journal j ON j.request_id=p.request_id
    WHERE o.organization_id=$1 AND ${vendor}=$2 AND p.network=$5 AND p.authorized_at >= $3 AND p.authorized_at < $4
    ORDER BY p.authorized_at,p.request_id LIMIT 5001`,[actor.organizationId,merchant,...times,network]);
  if(rows.length>5000)throw new PaymentError(422,'POLICY_REPLAY_TOO_LARGE');
  return {organizationId:actor.organizationId,merchantId:merchant,network,from:input.from,until:input.until,timezone:'UTC',
    tieBreak:'authorized time, then request ID',...replayDailyCap(rows,input.dailyCap)};
}

type ActivityFilter = SpendInput & {agentId?:string;taskId?:string;merchantId?:string;cursor?:string};
type ActivityPointer={time:string;request:string;kind:'payment'|'refund';scope:string};
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function readActivityPointer(cursor:string|undefined,scope:string):ActivityPointer|null {
  if(!cursor)return null;
  try {
    const p=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8')) as ActivityPointer;
    if(p.scope===scope && uuidPattern.test(p.request) && ['payment','refund'].includes(p.kind)
      && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(p.time)
      && new Date(p.time).toISOString()===p.time.slice(0,23)+'Z')return p;
  }catch{/* Reject malformed dates and cursor documents as one invalid cursor. */}
  throw new PaymentError(400,'INVALID_SPEND_CURSOR');
}

export async function organizationSpendActivity(pool:Pool,actor:WorkItemActor,input:ActivityFilter) {
  requireWorkItemPermission(actor,'read');
  const [start,end]=period(input),network=input.network??'arcTestnet';
  const scope=evidenceDigest([actor.organizationId,network,start,end,input.agentId??null,input.taskId??null,input.merchantId??null]);
  const prior=readActivityPointer(input.cursor,scope);
  // Preserve all six timestamp digits: converting through a JavaScript Date can skip same-millisecond postings.
  const {rows}=await pool.query(`SELECT p.request_id AS "requestId",t.agent_id AS "agentId",p.task_id AS "taskId",${vendor} AS "merchantId",
    cash.kind,to_char(cash.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "postedAt",
    cash.amount::text AS "amountUnits",cash.reference AS "paymentReference",p.network,
    CASE WHEN p.delivery_commitment ? 'trace' OR p.endpoint ~ '/trace/[0-9a-fA-F-]{36}$' THEN 'Transaction execution trace'
      ELSE 'Paid API request' END AS service,
    CASE WHEN p.delivery IS NULL THEN 'missing' WHEN p.commitment_satisfied IS TRUE THEN 'verified'
      WHEN p.commitment_satisfied IS FALSE THEN 'commitment-mismatch' ELSE 'received-unverified' END AS delivery
    ${scoped}
    JOIN gateway_payment_journal j ON j.request_id=p.request_id
    LEFT JOIN gateway_purchase_refund_evidence r ON r.request_id=p.request_id AND r.matches_purchase
    CROSS JOIN LATERAL (VALUES ('payment',j.posted_at,j.amount,j.transfer_id::text),('refund',r.posted_at,-j.amount,r.transaction_hash))
      cash(kind,at,amount,reference)
    WHERE o.organization_id=$1 AND p.network=$10 AND cash.at >= $2 AND cash.at < $3 AND ($4::uuid IS NULL OR t.agent_id=$4)
      AND ($5::uuid IS NULL OR p.task_id=$5) AND ($6::uuid IS NULL OR ${vendor}=$6)
      AND ($7::timestamptz IS NULL OR (cash.at,p.request_id,cash.kind)<($7::timestamptz,$8::uuid,$9::text))
    ORDER BY cash.at DESC,p.request_id DESC,cash.kind DESC LIMIT 26`,
    [actor.organizationId,start,end,input.agentId??null,input.taskId??null,input.merchantId??null,prior?.time??null,prior?.request??null,prior?.kind??null,network]);
  const items=rows.slice(0,25),last=items.at(-1);
  return {items,network,unit:'atomic-USDC',ordering:'posting-time',deliveryAsOf:'current',
    nextCursor:rows.length>25?Buffer.from(JSON.stringify({scope,time:last.postedAt,request:last.requestId,kind:last.kind})).toString('base64url'):null};
}
