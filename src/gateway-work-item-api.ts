import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { PaymentError } from './payments.js';
import { workItemIncidents, type WorkItemIncident } from './gateway-work-item-evidence.js';
import { listWorkItems, openWorkItem, readPurchaseTrail, readWorkItem, readWorkItemInvestigation, updateWorkItem, type WorkItemAction } from './gateway-work-items.js';
import { requireWorkItemPermission, type WorkItemActor, type WorkItemRole } from './work-item-access.js';
import { listWorkItemShadows, shadowWorkItem } from './work-item-shadow.js';
import { withModelAdmission, responseSignal } from './operator-model-admission.js';
import { modelInvestigator } from './payment-investigation-model.js';
import { collectWorkItemSource, readWorkItemSource } from './work-item-source.js';

const numericId = { type: 'string', pattern: '^[1-9][0-9]{0,17}$' };
const purchaseId = { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' };
const params = { type: 'object', required: ['id'], properties: { id: numericId } };
const owner = { enum: ['operations', 'finance'] };
const status = { enum: ['open', 'escalated', 'reviewed'] };
const transition = { type: 'object', additionalProperties: false, required: ['action','expectedVersion','note'],
  properties: { action: { enum: ['assign','escalate','accept','follow-up'] }, owner,
    expectedVersion: { type: 'integer', minimum: 1, maximum: 2147483647 }, note: { type: 'string', minLength: 1, maxLength: 2000 } } };

export function registerGatewayWorkItems(app: FastifyInstance, pool: Pool, authenticate: (req: FastifyRequest) => Promise<WorkItemActor>) {
  const queue = '/finance/operations/payment-work-items';
  const evidence = queue + '/purchases/:id/evidence';
  app.get<{Params:{id:string};Querystring:{before?:string}}>(queue+'/purchases/:id/trail',{schema:{
    params:{type:'object',required:['id'],properties:{id:purchaseId}},
    querystring:{type:'object',additionalProperties:false,properties:{before:numericId}},
  }},async (request,reply) => {
    reply.header('Cache-Control','no-store');
    return readPurchaseTrail(pool,request.params.id,await authenticate(request),request.query.before);
  });
  app.post<{ Params: { id: string } }>(evidence, { schema: {
    params: { type:'object', required:['id'], properties:{ id:purchaseId } },
    body: { type:'object', additionalProperties:false, properties:{} },
  } }, async (request, reply) => {
    reply.header('Cache-Control','no-store');
    return reply.code(201).send(await collectWorkItemSource(pool,request.params.id,await authenticate(request)));
  });
  app.get<{ Params: { id: string; runId: string } }>(evidence + '/:runId', { schema: {
    params: { type:'object', required:['id','runId'], properties:{ id:purchaseId, runId:numericId } },
  } }, async (request, reply) => {
    reply.header('Cache-Control','no-store');
    return readWorkItemSource(pool,request.params.id,request.params.runId,await authenticate(request));
  });
  app.post<{ Params: { id: string; runId: string }; Body: { incident: WorkItemIncident; planner?: 'rules' | 'model'; fallbackToRules?: boolean } }>(
    '/finance/gateway-purchases/:id/investigation/:runId/work-items', { schema: {
      params: { type: 'object', required: ['id','runId'], properties: { id: purchaseId, runId: numericId } },
      body: { type: 'object', additionalProperties: false, required: ['incident'],
        properties: { incident: { enum: workItemIncidents }, planner: { enum: ['rules','model'] }, fallbackToRules: {type:'boolean'} } },
    } }, async (request, reply) => {
      const actor = await authenticate(request);
      requireWorkItemPermission(actor, 'open');
      reply.header('Cache-Control', 'no-store');
      const name = request.body.planner === 'model' ? process.env.GATEWAY_WORK_ITEM_MODEL : undefined;
      if (request.body.planner === 'model' && !name) throw new PaymentError(409, 'WORK_ITEM_MODEL_DISABLED');
      const {id,runId}=request.params, {incident}=request.body;
      const cancel=responseSignal(reply);
      try {
        const result=name ? await withModelAdmission(pool,actor,'work-item:'+runId+':'+incident,cancel.signal,
          signal=>openWorkItem(pool,id,runId,incident,actor,{name,policy:modelInvestigator(name,fetch,'witness-guided-v2'),signal,fallbackToRules:request.body.fallbackToRules}))
          : await openWorkItem(pool,id,runId,incident,actor);
        return reply.code(result.created ? 201 : 200).send(result);
      } finally {cancel.dispose();}
    });
  app.get<{Params:{id:string};Querystring:{before?:string}}>(queue+'/:id/shadows',{schema:{params,
    querystring:{type:'object',additionalProperties:false,properties:{before:numericId}}}},async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    return listWorkItemShadows(pool,await authenticate(request),request.params.id,request.query.before);
  });
  app.post<{Params:{id:string};Body:{attempt:string}}>(queue+'/:id/shadows',{schema:{params,body:{type:'object',
    additionalProperties:false,required:['attempt'],properties:{attempt:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$'}}}}},async(request,reply)=>{
    const actor=await authenticate(request); requireWorkItemPermission(actor,'open');
    const name=process.env.GATEWAY_WORK_ITEM_MODEL;
    if (!name) throw new PaymentError(409,'WORK_ITEM_MODEL_DISABLED');
    const cancel=responseSignal(reply);
    try {
      const result=await shadowWorkItem(pool,actor,request.params.id,request.body.attempt,name,modelInvestigator(name,fetch,'witness-guided-v2'),cancel.signal);
      return reply.header('Cache-Control','no-store').code(result.run.status==='running'?202:result.created?201:200).send(result);
    } finally {cancel.dispose();}
  });
  app.get<{ Querystring: { before?: string; owner?: WorkItemRole; status?: 'open' | 'escalated' | 'reviewed' } }>(queue,
    { schema: { querystring: { type: 'object', additionalProperties: false, properties: { before: numericId, owner, status } } } },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return listWorkItems(pool,await authenticate(request),request.query.before,request.query.owner,request.query.status);
    });
  app.get<{ Params: { id: string } }>(queue + '/:id', { schema: { params } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readWorkItem(pool,request.params.id,await authenticate(request));
  });
  app.get<{ Params: { id: string } }>(queue + '/:id/investigation', { schema: { params } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readWorkItemInvestigation(pool,request.params.id,await authenticate(request));
  });
  app.post<{ Params: { id: string }; Body: WorkItemAction & { owner?: WorkItemRole } }>(queue + '/:id/transitions',
    { schema: { params, body: transition } }, async (request, reply) => {
      const actor = await authenticate(request);
      reply.header('Cache-Control', 'no-store');
      if ((request.body.action === 'assign') !== (request.body.owner !== undefined)) throw new PaymentError(400, 'INVALID_WORK_ITEM_OWNER');
      return updateWorkItem(pool,request.params.id,request.body,actor);
    });
}
