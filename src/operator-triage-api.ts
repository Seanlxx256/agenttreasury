import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {priorities,routeOperatorCase,triageQueue,type CaseKind} from './operator-triage.js';
import {requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';

export function registerTriage(app:FastifyInstance,pool:Pool,authenticate:(req:FastifyRequest)=>Promise<WorkItemActor>){
  const path='/finance/operations/triage';
  app.get<{Querystring:{before?:string}}>(path+'/credential-events',{schema:{querystring:{type:'object',additionalProperties:false,
    properties:{before:{type:'string',pattern:'^[1-9][0-9]{0,17}$'}}}}},async(req,reply)=>{
    const actor=await authenticate(req);requireWorkItemPermission(actor,'assign');
    const {rows}=await pool.query(`SELECT id::text,operator_id AS "operatorId",identity_kind AS "identityKind",actor_database_role AS "databasePrincipal",
      action,target_role AS role,permissions,expires_at AS "expiresAt",revoked_at AS "revokedAt",previous_grants AS "previousGrants",
      secret_rotated AS "secretRotated",occurred_at AS "occurredAt" FROM operator_credential_events
      WHERE organization_id=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 26`,[actor.organizationId,req.query.before??null]);
    return reply.header('Cache-Control','no-store').send({items:rows.slice(0,25),nextBefore:rows.length>25?rows[24].id:null});
  });
  app.get(path+'/model-activity',async(req,reply)=>{
    const actor=await authenticate(req);requireWorkItemPermission(actor,'read');
    const {rows:[totals]}=await pool.query(`SELECT count(*)::int AS "started",
      count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS "finished",
      count(*) FILTER (WHERE finished_at IS NULL AND expires_at>clock_timestamp())::int AS "active",
      count(*) FILTER (WHERE finished_at IS NULL AND expires_at<=clock_timestamp())::int AS "expiredWithoutFinish",
      (SELECT count(*)::int FROM operator_access_denials WHERE organization_id=$1 AND occurred_at>=clock_timestamp()-interval '1 hour'
       AND reason='MODEL_ADMISSION_LIMIT') AS "capacityDenials"
      FROM operator_model_admissions WHERE organization_id=$1 AND started_at>=clock_timestamp()-interval '1 hour'`,[actor.organizationId]);
    return reply.header('Cache-Control','no-store').send({organizationId:actor.organizationId,windowSeconds:3600,totals});
  });
  app.get<{Querystring:{queue?:'mine'|'team'|'needs-owner';cursor?:string}}>(path,{schema:{querystring:{
    type:'object',additionalProperties:false,properties:{queue:{enum:['mine','team','needs-owner']},cursor:{type:'string',minLength:1,maxLength:600,pattern:'^[A-Za-z0-9_-]+$'}}
  }}},async(req,reply)=>{reply.header('Cache-Control','no-store');return triageQueue(pool,await authenticate(req),req.query.queue??'team',req.query.cursor);});
  app.post<{Params:{kind:CaseKind;id:string};Body:Parameters<typeof routeOperatorCase>[4]}>(path+'/:kind/:id/routing',{schema:{
    params:{type:'object',additionalProperties:false,required:['id','kind'],properties:{id:{type:'string',pattern:'^[1-9][0-9]{0,17}$'},kind:{enum:['payment','supplier']}}},
    body:{type:'object',additionalProperties:false,required:['expectedVersion','assigneeId','priority','dueAt','note'],properties:{
      expectedVersion:{type:'integer',minimum:1,maximum:2147483646},assigneeId:{anyOf:[{type:'null'},{type:'string',pattern:'^[a-z][a-z0-9._-]{0,63}$'}]},
      priority:{enum:priorities},dueAt:{type:'string',format:'date-time',maxLength:40},note:{type:'string',pattern:'\\S',maxLength:1000}
    }}
  }},async(req,reply)=>{
    const result=await routeOperatorCase(pool,await authenticate(req),req.params.kind,req.params.id,req.body);
    return reply.header('Cache-Control','no-store').code(result.created?201:200).send(result);
  });
}
