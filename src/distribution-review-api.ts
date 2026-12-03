import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { transaction } from './db.js';
import { PaymentError } from './payments.js';
import { reconcileDistribution, type DistributionInput } from './distribution-review.js';
import { authorizeWorkItemWrite, requireWorkItemPermission, type WorkItemActor } from './work-item-access.js';

const object = (properties:Record<string,unknown>, required=Object.keys(properties)) => ({type:'object',additionalProperties:false,properties,required});
const ref={type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$'};
const address={type:'string',pattern:'^0x[0-9a-fA-F]{40}$'};
const amount={type:'string',pattern:'^(0|[1-9][0-9]{0,35})$'};
const id={type:'string',pattern:'^[1-9][0-9]{0,17}$'};
const input=object({mode:{const:'simulated'},reference:ref,recordDate:{type:'string',format:'date'},poolUnits:amount,asset:{const:'USDC'},network:{const:'arcTestnet'},
  holders:{type:'array',minItems:1,maxItems:1000,items:object({holderId:ref,shares:{type:'string',pattern:'^[1-9][0-9]{0,35}$'},recipient:address,sourceRef:ref})},
  transfers:{type:'array',maxItems:2000,items:object({holderId:ref,txHash:{type:'string',pattern:'^0x[0-9a-fA-F]{64}$'},logIndex:{type:'integer',minimum:0,maximum:2147483647},
    recipient:address,amount,sourceRef:ref},['txHash','logIndex','recipient','amount','sourceRef'])}});
const publicFields='id::text,reference,source_digest AS "sourceDigest",recorded_by AS "recordedBy",recorded_at AS "recordedAt"';

export function registerDistributions(app:FastifyInstance,pool:Pool,auth:(req:FastifyRequest)=>Promise<WorkItemActor>) {
  const base='/finance/operations/distribution-reviews';
  app.post<{Body:DistributionInput}>(base,{bodyLimit:1_000_000,schema:{body:input}},async(req,reply)=>{
    const actor=await auth(req);
    if(actor.role!=='finance')throw new PaymentError(403,'FINANCE_REQUIRED');
    const result=await transaction(pool,async c=>{
      await authorizeWorkItemWrite(c,actor,'collect-evidence');
      const {source,sourceDigest,report}=reconcileDistribution(req.body);
      const key=[actor.organizationId,req.body.reference];
      const {rows:[created]}=await c.query(`INSERT INTO simulated_distribution_reviews(organization_id,reference,source_digest,input,report,recorded_by)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,reference) DO NOTHING RETURNING ${publicFields}`,
        [...key,sourceDigest,JSON.stringify(source),JSON.stringify(report),actor.operatorId]);
      if(created)return {created:true,...created,totals:report.totals};
      const {rows:[existing]}=await c.query(`SELECT ${publicFields} FROM simulated_distribution_reviews WHERE organization_id=$1 AND reference=$2`,key);
      if(existing.sourceDigest!==sourceDigest)throw new PaymentError(409,'DISTRIBUTION_REFERENCE_CONFLICT');
      return {created:false,...existing,totals:report.totals};
    });
    return reply.header('Cache-Control','no-store').code(result.created?201:200).send(result);
  });
  app.get<{Querystring:{before?:string}}>(base,{schema:{querystring:object({before:id},[])}},async(req,reply)=>{
    const actor=await auth(req); requireWorkItemPermission(actor,'read');
    const {rows}=await pool.query(`SELECT ${publicFields},report->'totals' AS totals FROM simulated_distribution_reviews
      WHERE organization_id=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 26`,[actor.organizationId,req.query.before??null]);
    reply.header('Cache-Control','no-store');return {items:rows.slice(0,25),nextBefore:rows.length>25?rows[24].id:null};
  });
  app.get<{Params:{id:string}}>(base+'/:id',{schema:{params:object({id})}},async(req,reply)=>{
    const actor=await auth(req);requireWorkItemPermission(actor,'read');
    const {rows:[row]}=await pool.query(`SELECT ${publicFields},input,report FROM simulated_distribution_reviews WHERE organization_id=$1 AND id=$2`,[actor.organizationId,req.params.id]);
    if(!row)throw new PaymentError(404,'DISTRIBUTION_REVIEW_NOT_FOUND');
    return reply.header('Cache-Control','no-store').send(row);
  });
}
