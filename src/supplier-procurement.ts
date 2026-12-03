import type {Pool,PoolClient} from 'pg';
import {transaction} from './db.js';
import {PaymentError} from './payments.js';
import {gatewayNetworkConfig,gatewayTracePrice} from './gateway-x402.js';
import {discoverCircle,normalizeDiscovery,type DiscoveryOffer} from './procurement-discovery.js';
import {authorizeWorkItemWrite,requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';

type Page=ReturnType<typeof normalizeDiscovery>;
const pageFields='id::text,source,query_text AS query,page_offset AS "offset",digest,snapshot,captured_at AS "capturedAt"';
const fields=`q.id::text,q.discovery_id::text AS "pageId",q.offer_hash AS "offerHash",q.offer,q.delivery_terms AS "deliveryTerms",
  q.reason,q.requester,q.created_at AS "createdAt",d.source,d.digest AS "pageDigest",e.version,coalesce(e.decision,'pending') AS decision,
  e.reviewer,e.reason AS "reviewReason",e.valid_until AS "validUntil"`;
const from=`FROM supplier_procurement_requests q JOIN procurement_discovery_pages d ON d.id=q.discovery_id AND d.organization_id=q.organization_id
  LEFT JOIN LATERAL(SELECT * FROM supplier_procurement_events WHERE request_id=q.id ORDER BY version DESC LIMIT 1) e ON true`;
function named(actor:WorkItemActor){
  if(!actor.operatorId)throw new PaymentError(403,'PERSONAL_OPERATOR_REQUIRED');
  return actor.operatorId;
}
function finance(actor:WorkItemActor){if(actor.role!=='finance')throw new PaymentError(403,'FINANCE_REQUIRED');return named(actor);}

export async function captureDiscovery(pool:Pool,actor:WorkItemActor,query:string,offset:number,fixture?:unknown,request:typeof fetch=fetch) {
  const operator=named(actor);requireWorkItemPermission(actor,'open');
  const source=fixture===undefined?'circle-public':'test-fixture';
  const snapshot=fixture===undefined?await discoverCircle(query,offset,request):normalizeDiscovery(fixture);
  if(snapshot.offset!==offset)throw new PaymentError(422,'DISCOVERY_OFFSET_MISMATCH');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'open');const {rows:[row]}=await c.query(`INSERT INTO procurement_discovery_pages
      (organization_id,source,query_text,page_offset,snapshot,digest,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${pageFields}`,
      [actor.organizationId,source,query,offset,JSON.stringify(snapshot),snapshot.rawDigest,operator]);
    return row;
  });
}
export async function proposeSupplier(pool:Pool,actor:WorkItemActor,pageId:string,offerHash:string,deliveryTerms:string,reason:string) {
  const operator=named(actor);
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'open');
    const {rows:[page]}=await c.query<{snapshot:Page}>(`SELECT snapshot FROM procurement_discovery_pages WHERE id=$1 AND organization_id=$2 FOR SHARE`,[pageId,actor.organizationId]);
    if(!page)throw new PaymentError(404,'DISCOVERY_PAGE_NOT_FOUND');
    const offer=page.snapshot.offers.find(o=>o.hash===offerHash);
    if(!offer)throw new PaymentError(404,'DISCOVERY_OFFER_NOT_FOUND');
    const {rows:[row]}=await c.query(`INSERT INTO supplier_procurement_requests(organization_id,discovery_id,offer_hash,offer,delivery_terms,reason,requester)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(discovery_id,offer_hash) DO NOTHING RETURNING id::text`,
      [actor.organizationId,pageId,offerHash,JSON.stringify(offer.listing),deliveryTerms.trim(),reason.trim(),operator]);
    if(row)return {id:row.id as string,created:true};
    const {rows:[prior]}=await c.query(`SELECT id::text,requester,delivery_terms,reason FROM supplier_procurement_requests WHERE discovery_id=$1 AND offer_hash=$2`,[pageId,offerHash]);
    if(prior.requester!==operator||prior.delivery_terms!==deliveryTerms.trim()||prior.reason!==reason.trim())throw new PaymentError(409,'PROCUREMENT_APPLICATION_EXISTS');
    return {id:prior.id as string,created:false};
  });
}
export async function listProcurement(pool:Pool,actor:WorkItemActor,before?:string) {
  requireWorkItemPermission(actor,'read');
  const {rows}=await pool.query(`SELECT ${fields} ${from} WHERE q.organization_id=$1 AND ($2::bigint IS NULL OR q.id<$2) ORDER BY q.id DESC LIMIT 51`,[actor.organizationId,before??null]);
  return {items:rows.slice(0,50),nextBefore:rows.length>50?rows[49].id:null};
}
export async function procurementDetail(pool:Pool,actor:WorkItemActor,id:string) {
  requireWorkItemPermission(actor,'read');
  const {rows:[record]}=await pool.query(`SELECT ${fields},(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY version),'[]'::jsonb) FROM supplier_procurement_events h WHERE h.request_id=q.id) AS history
    ${from} WHERE q.organization_id=$1 AND q.id=$2`,[actor.organizationId,id]);
  if(!record)throw new PaymentError(404,'PROCUREMENT_NOT_FOUND');
  return record;
}
export async function reviewSupplier(pool:Pool,actor:WorkItemActor,id:string,body:{expectedVersion:number;decision:'approved'|'declined'|'revoked';reason:string;validUntil?:string}) {
  const operator=finance(actor),expires=body.validUntil?new Date(body.validUntil):null;
  if((body.decision==='approved')!==!!expires)throw new PaymentError(422,'INVALID_PROCUREMENT_EXPIRY');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'accept');
    const {rows:[q]}=await c.query('SELECT requester FROM supplier_procurement_requests WHERE organization_id=$1 AND id=$2 FOR UPDATE',[actor.organizationId,id]);
    if(!q)throw new PaymentError(404,'PROCUREMENT_NOT_FOUND');
    if(q.requester===operator)throw new PaymentError(403,'INDEPENDENT_PROCUREMENT_REVIEW_REQUIRED');
    const {rows:[prior]}=await c.query('SELECT * FROM supplier_procurement_events WHERE request_id=$1 ORDER BY version DESC LIMIT 1',[id]);
    if(prior?.version===body.expectedVersion+1 && prior.reviewer===operator && prior.reason===body.reason.trim() && prior.decision===body.decision &&
      (prior.valid_until?.toISOString()??null)===(expires?.toISOString()??null))return {version:prior.version as number,created:false};
    if((prior?.version??0)!==body.expectedVersion || (prior?prior.decision!=='approved'||body.decision!=='revoked':body.decision==='revoked'))throw new PaymentError(409,'PROCUREMENT_DECISION_CONFLICT');
    if(expires && (+expires<=Date.now()||+expires>Date.now()+90*86400000))throw new PaymentError(422,'INVALID_PROCUREMENT_EXPIRY');
    const version=body.expectedVersion+1;
    await c.query(`INSERT INTO supplier_procurement_events(request_id,version,decision,reviewer,reason,valid_until) VALUES($1,$2,$3,$4,$5,$6)`,[id,version,body.decision,operator,body.reason.trim(),expires]);
    return {version,created:true};
  });
}

type Grant={origin:string;recipient:string;network:string;organizationId:string};
function compatible(offer:DiscoveryOffer,g:Grant) {
  const net=gatewayNetworkConfig('arcTestnet');
  return g.network==='arcTestnet'&&offer.network===net.network&&offer.asset===net.usdc.toLowerCase()&&offer.supportsGateway&&offer.scheme==='exact'&&
    offer.payTo===g.recipient&&offer.price===gatewayTracePrice&&offer.method==='POST'&&offer.resource===g.origin+'/trace/{requestId}';
}
export async function bindProcurement(pool:Pool,actor:WorkItemActor,id:string,taskId:string) {
  const operator=finance(actor);
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'accept');
    const {rows:[grant]}=await c.query<Grant>(`SELECT g.origin,g.recipient,g.network,a.organization_id AS "organizationId"
      FROM gateway_task_grants g JOIN research_tasks t ON t.id=g.task_id JOIN agents a ON a.id=t.agent_id
      WHERE g.task_id=$1 AND a.organization_id=$2 FOR UPDATE OF t,g`,[taskId,actor.organizationId]);
    if(!grant)throw new PaymentError(404,'PROCUREMENT_TASK_NOT_FOUND');
    const {rows:[q]}=await c.query(`SELECT offer FROM supplier_procurement_requests WHERE organization_id=$1 AND id=$2 FOR SHARE`,[actor.organizationId,id]);
    if(!q)throw new PaymentError(404,'PROCUREMENT_NOT_FOUND');
    const {rows:[current]}=await c.query(`SELECT decision='approved' AND valid_until>clock_timestamp() AS valid FROM supplier_procurement_events
      WHERE request_id=$1 ORDER BY version DESC LIMIT 1`,[id]);
    if(!current?.valid)throw new PaymentError(409,'CURRENT_PROCUREMENT_APPROVAL_REQUIRED');
    if(!compatible(q.offer,grant))throw new PaymentError(422,'SERVICE_INCOMPATIBLE_WITH_TRACE_GRANT');
    const {rowCount}=await c.query(`INSERT INTO task_procurement_bindings(task_id,request_id,operator_id) VALUES($1,$2,$3)
      ON CONFLICT(task_id) DO UPDATE SET request_id=excluded.request_id,operator_id=excluded.operator_id,effective_at=now()
      WHERE task_procurement_bindings.request_id<>excluded.request_id`,[taskId,id,operator]);
    if(rowCount)await c.query('INSERT INTO task_procurement_history(task_id,request_id,operator_id) VALUES($1,$2,$3)',[taskId,id,operator]);
    return {taskId,requestId:id,changed:!!rowCount};
  });
}
// Call with the task row already locked. A shared lock on the application serializes revocation with signing.
export async function checkProcurementGrant(c:PoolClient,taskId:string,g:Grant) {
  const {rows:[q]}=await c.query(`SELECT q.id,q.offer,q.organization_id FROM task_procurement_bindings b JOIN supplier_procurement_requests q ON q.id=b.request_id
    WHERE b.task_id=$1 FOR SHARE OF q`,[taskId]);
  if(!q)return;
  const {rows:[latest]}=await c.query(`SELECT decision='approved' AND valid_until>clock_timestamp() AS valid FROM supplier_procurement_events
    WHERE request_id=$1 ORDER BY version DESC LIMIT 1`,[q.id]);
  if(q.organization_id!==g.organizationId||!latest?.valid||!compatible(q.offer,g))throw new PaymentError(403,'PROCUREMENT_GRANT_INACTIVE');
}
