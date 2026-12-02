import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { PaymentError } from './payments.js';
import { workItemIncidents, type WorkItemIncident } from './gateway-work-item-evidence.js';
import { listWorkItems, openWorkItem, readWorkItem, readWorkItemInvestigation, updateWorkItem, type WorkItemAction, type WorkItemRole } from './gateway-work-items.js';
import { modelInvestigator } from './payment-investigation-model.js';

const numericId = { type: 'string', pattern: '^[1-9][0-9]{0,17}$' };
const purchaseId = { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' };
const params = { type: 'object', required: ['id'], properties: { id: numericId } };
const owner = { enum: ['operations', 'finance'] };
const status = { enum: ['open', 'escalated', 'reviewed'] };
const transition = { type: 'object', additionalProperties: false, required: ['action','expectedVersion','note'],
  properties: { action: { enum: ['assign','escalate','accept','follow-up'] }, owner,
    expectedVersion: { type: 'integer', minimum: 1, maximum: 2147483647 }, note: { type: 'string', minLength: 1, maxLength: 2000 } } };

export function registerGatewayWorkItems(app: FastifyInstance, pool: Pool, authenticate: (req: FastifyRequest) => WorkItemRole) {
  const queue = '/finance/operations/payment-work-items';
  app.post<{ Params: { id: string; runId: string }; Body: { incident: WorkItemIncident; planner?: 'rules' | 'model' } }>(
    '/finance/gateway-purchases/:id/investigation/:runId/work-items', { schema: {
      params: { type: 'object', required: ['id','runId'], properties: { id: purchaseId, runId: numericId } },
      body: { type: 'object', additionalProperties: false, required: ['incident'],
        properties: { incident: { enum: workItemIncidents }, planner: { enum: ['rules','model'] } } },
    } }, async (request, reply) => {
      const role = authenticate(request);
      reply.header('Cache-Control', 'no-store');
      const name = request.body.planner === 'model' ? process.env.GATEWAY_WORK_ITEM_MODEL : undefined;
      if (request.body.planner === 'model' && !name) throw new PaymentError(409, 'WORK_ITEM_MODEL_DISABLED');
      const result = await openWorkItem(pool,request.params.id,request.params.runId,request.body.incident,role,
        name ? { name, policy: modelInvestigator(name) } : undefined);
      return reply.code(result.created ? 201 : 200).send(result);
    });
  app.get<{ Querystring: { before?: string; owner?: WorkItemRole; status?: 'open' | 'escalated' | 'reviewed' } }>(queue,
    { schema: { querystring: { type: 'object', additionalProperties: false, properties: { before: numericId, owner, status } } } },
    async (request, reply) => {
      authenticate(request);
      reply.header('Cache-Control', 'no-store');
      return listWorkItems(pool,request.query.before,request.query.owner,request.query.status);
    });
  app.get<{ Params: { id: string } }>(queue + '/:id', { schema: { params } }, async (request, reply) => {
    authenticate(request);
    reply.header('Cache-Control', 'no-store');
    return readWorkItem(pool,request.params.id);
  });
  app.get<{ Params: { id: string } }>(queue + '/:id/investigation', { schema: { params } }, async (request, reply) => {
    authenticate(request);
    reply.header('Cache-Control', 'no-store');
    return readWorkItemInvestigation(pool,request.params.id);
  });
  app.post<{ Params: { id: string }; Body: WorkItemAction & { owner?: WorkItemRole } }>(queue + '/:id/transitions',
    { schema: { params, body: transition } }, async (request, reply) => {
      const role = authenticate(request);
      reply.header('Cache-Control', 'no-store');
      if ((request.body.action === 'assign') !== (request.body.owner !== undefined)) throw new PaymentError(400, 'INVALID_WORK_ITEM_OWNER');
      return updateWorkItem(pool,request.params.id,request.body,role);
    });
}
