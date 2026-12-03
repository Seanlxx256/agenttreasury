import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {WorkItemActor} from './work-item-access.js';
import {bindProcurement,captureDiscovery,listProcurement,procurementDetail,proposeSupplier,reviewSupplier} from './supplier-procurement.js';

const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:'object',additionalProperties:false,required,properties});
const text=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const id={type:'string',pattern:'^[1-9][0-9]{0,17}$'},params=object({id}),offset={type:'integer',minimum:0,maximum:100000};
export function registerProcurement(app:FastifyInstance,pool:Pool,auth:(req:FastifyRequest)=>Promise<WorkItemActor>) {
  const base='/finance/operations/procurement';
  app.post<{Body:{query:string;offset:number}}>(base+'/discovery',{schema:{body:object({query:text(120),offset})}},async(req,reply)=>{
    const page=await captureDiscovery(pool,await auth(req),req.body.query,req.body.offset);
    return reply.header('Cache-Control','no-store').code(201).send(page);
  });
  app.post<{Body:{query:string;offset:number;page:unknown}}>(base+'/fixture-pages',{bodyLimit:400000,schema:{body:object({query:text(120),offset,page:{type:'object'}})}},async(req,reply)=>{
    const page=await captureDiscovery(pool,await auth(req),req.body.query,req.body.offset,req.body.page);
    return reply.header('Cache-Control','no-store').code(201).send(page);
  });
  app.post<{Params:{id:string};Body:{offerHash:string;deliveryTerms:string;reason:string}}>(base+'/pages/:id/applications',{schema:{params,body:object({
    offerHash:{type:'string',pattern:'^[0-9a-f]{64}$'},deliveryTerms:text(1000),reason:text(1000)})}},async(req,reply)=>{
      const {offerHash,deliveryTerms,reason}=req.body;
      const result=await proposeSupplier(pool,await auth(req),req.params.id,offerHash,deliveryTerms,reason);
      return reply.header('Cache-Control','no-store').code(result.created?201:200).send(result);
  });
  app.get<{Querystring:{before?:string}}>(base+'/applications',{schema:{querystring:object({before:id},[])}},async(req,reply)=>{
    reply.header('Cache-Control','no-store');return listProcurement(pool,await auth(req),req.query.before);});
  app.get<{Params:{id:string}}>(base+'/applications/:id',{schema:{params}},async(req,reply)=>{
    reply.header('Cache-Control','no-store');return procurementDetail(pool,await auth(req),req.params.id);});
  app.post<{Params:{id:string};Body:Parameters<typeof reviewSupplier>[3]}>(base+'/applications/:id/decisions',{schema:{params,body:object({
    expectedVersion:{type:'integer',minimum:0,maximum:2},decision:{enum:['approved','declined','revoked']},reason:text(1000),
    validUntil:{type:'string',format:'date-time'}},['expectedVersion','decision','reason'])}},async(req,reply)=>{
      const result=await reviewSupplier(pool,await auth(req),req.params.id,req.body);
      return reply.header('Cache-Control','no-store').code(result.created?201:200).send(result);
  });
  app.post<{Params:{id:string};Body:{taskId:string}}>(base+'/applications/:id/task-bindings',{schema:{params,
    body:object({taskId:{type:'string',pattern:'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'}})}},async(req,reply)=>{
      reply.header('Cache-Control','no-store');return bindProcurement(pool,await auth(req),req.params.id,req.body.taskId);
  });
}
