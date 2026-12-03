import { recoveryCheckpointPin, recoveryCheckpointMatches } from './recovery-admission.js';
import { schemaVersion } from './migrate.js';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { registerFinanceConsole } from './finance-console.js';
import { operatorTokenFormat } from './work-item-access.js';
import type { OperationsCache } from './operations-cache.js';
import { deliverPayment } from './delivery.js';
import type { MerchantConfig } from './merchant.js';
import { decideRefund, requestRefund } from './refund-requests.js';
import { decideGatewayRefund, requestGatewayRefund } from './gateway-refund-requests.js';
import { raiseGatewayDeliveryDispute } from './gateway-delivery-disputes.js';
import { getPaymentLedger } from './ledger.js';
import { createIntent, getIntent, PaymentError, tokenDigest } from './payments.js';
import type { Purchase } from './payments.js';

const uuid = {
  type: 'string',
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
} as const;

export { tokenDigest } from './payments.js';

export function buildApp(
  pool: Pool, logger = false, delivery?: { merchant: MerchantConfig; fetcher?: typeof fetch },
  financeToken?: string, localDemo = false, operationsToken?: string, operationsCache?: OperationsCache,
  recoveryPin=process.env.OPERATOR_RECOVERY_REQUIRED_PIN,
) {
  if (financeToken && financeToken === operationsToken) {
    throw new Error('Finance and Gateway operations tokens must be distinct');
  }
  if ([financeToken, operationsToken].some(token => token && operatorTokenFormat.test(token))) {
    throw new Error('Shared tokens must be distinct from the personal work item credential format');
  }
  const app = Fastify({
    logger,
    genReqId: () => randomUUID(),
    bodyLimit: 8192,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  if(recoveryPin!==undefined){
    recoveryCheckpointPin(recoveryPin);
    app.addHook('onRequest',async(request,reply)=>{
      if(request.routeOptions.url==='/health/live')return;
      try {
        if(await recoveryCheckpointMatches(pool,recoveryPin))return;
      }catch(error){
        request.log.warn({errorType:error instanceof Error?error.name:'unknown'},'Recovery checkpoint lookup unavailable');
      }
      return reply.header('Cache-Control','no-store').code(503).send({code:'IDENTITY_RECOVERY_REQUIRED'});
    });
  }

  async function authenticate(request: FastifyRequest) {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw new PaymentError(401, 'UNAUTHORIZED');

    const { rows: [agent] } = await pool.query<{ id: string }>(
      'SELECT id FROM agents WHERE token_digest = $1 AND enabled', [tokenDigest(token)],
    );
    if (!agent) throw new PaymentError(401, 'UNAUTHORIZED');
    return agent.id;
  }

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof PaymentError) {
      if (error.statusCode === 401) reply.header('www-authenticate', 'Bearer');
      return reply.code(error.statusCode).send({ code: error.code });
    }
    if (error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' &&
        error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ code: 'INVALID_REQUEST' });
    }
    request.log.error({ errorType: error instanceof Error ? error.name : 'unknown' }, 'Request failed');
    return reply.code(500).send({ code: 'INTERNAL_ERROR' });
  });

  app.addHook('onResponse', async (request, reply) => {
    const params = request.params as { id?: string } | undefined;
    request.log.info({ event: 'http_completed', route: request.routeOptions.url,
      resourceId: params?.id, statusCode: reply.statusCode, durationMs: reply.elapsedTime }, 'Request completed');
  });
  app.get('/health/live', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (request, reply) => {
    try {
      const { rowCount } = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [schemaVersion]);
      if (rowCount === 1) return { status: 'ready' };
    } catch (error) {
      request.log.warn({ errorType: error instanceof Error ? error.name : 'unknown' }, 'Database readiness check failed');
    }
    return reply.code(503).send({ status: 'unavailable' });
  });

  app.post<{ Body: Purchase; Headers: { 'idempotency-key': string } }>(
    '/payment-intents',
    {
      schema: {
        headers: {
          type: 'object',
          required: ['idempotency-key'],
          properties: { 'idempotency-key': { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' } },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['taskId', 'serviceId', 'requestId'],
          properties: { taskId: uuid, serviceId: uuid, requestId: uuid },
        },
      },
    },
    async (request, reply) => {
      const agentId = await authenticate(request);
      const { intent, created } = await createIntent(
        pool, agentId, request.headers['idempotency-key'], request.body,
      );
      return reply.code(created ? 201 : 200)
        .header('location', `/payment-intents/${intent.id}`).send(intent);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/payment-intents/:id',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } },
    async (request) => getIntent(pool, await authenticate(request), request.params.id),
  );

  app.get<{ Params: { id: string } }>(
    '/payment-intents/:id/ledger',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } },
    async (request) => getPaymentLedger(pool, await authenticate(request), request.params.id),
  );

  app.post<{ Params: { id: string } }>(
    '/payment-intents/:id/delivery',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuid } } } },
    async (request) => {
      const agentId = await authenticate(request);
      if (!delivery) throw new PaymentError(503, 'DELIVERY_NOT_CONFIGURED');
      return deliverPayment(pool, delivery.merchant, agentId, request.params.id, delivery.fetcher);
    },
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>('/payment-intents/:id/refund-request', {
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: uuid } },
      body: { type: 'object', required: ['reason'], additionalProperties: false,
        properties: { reason: { type: 'string', minLength: 1, maxLength: 500 } } },
    },
  }, async (request) => requestRefund(pool, request.params.id, await authenticate(request), request.body.reason));

  const namedWrites = process.env.WORK_ITEM_REQUIRE_NAMED_WRITES === 'true';
  const sharedReadScope=process.env.OPS_SHARED_READ_SCOPE ?? 'legacy';
  if(!['aggregate','legacy'].includes(sharedReadScope))throw new Error('OPS_SHARED_READ_SCOPE must be aggregate or legacy');
  const deniedSharedRoles=new WeakMap<FastifyRequest,string>();
  app.addHook('onError',async(request,_reply,error)=>{
    const role=deniedSharedRoles.get(request);
    if(!role || !(error instanceof PaymentError))return;
    try{
      await pool.query(`INSERT INTO operator_access_denials(request_id,role,method,route,status,reason)
        VALUES($1,$2,$3,$4,$5,$6)`,[request.id,role,request.method,request.routeOptions.url,error.statusCode,error.code]);
    }catch{request.log.error({event:'operator_denial_audit_unavailable',requestId:request.id},'Could not persist the shared credential denial');}
  });
  function authenticateConsole(request: FastifyRequest) {
    if (!financeToken && !operationsToken) throw new PaymentError(503, 'FINANCE_NOT_CONFIGURED');
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw new PaymentError(401, 'UNAUTHORIZED');
    const digest = tokenDigest(token);
    const role = financeToken && timingSafeEqual(digest, tokenDigest(financeToken)) ? 'finance' :
      operationsToken && timingSafeEqual(digest, tokenDigest(operationsToken)) ? 'operations' : undefined;
    if (!role) throw new PaymentError(401, 'UNAUTHORIZED');
    if (sharedReadScope==='aggregate' && (!['GET','HEAD'].includes(request.method) || request.routeOptions.url!=='/finance/operations/metrics')) {
      deniedSharedRoles.set(request,role);throw new PaymentError(403,'NAMED_ORGANIZATION_IDENTITY_REQUIRED');
    }
    if (namedWrites && !['GET','HEAD'].includes(request.method)) throw new PaymentError(403, 'WORK_ITEM_PERMISSION_REQUIRED');
    return role;
  }

  function authenticateFinance(request: FastifyRequest) {
    if (authenticateConsole(request) !== 'finance') throw new PaymentError(403, 'FINANCE_ROLE_REQUIRED');
  }

  registerFinanceConsole(app, pool, authenticateConsole, authenticateFinance, localDemo, operationsCache);
  app.addHook('onClose', async () => { operationsCache?.close(); });

  app.post<{ Params: { id: string }; Body: { decision: 'APPROVED' | 'DENIED' } }>(
    '/finance/payment-intents/:id/refund-decision', {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuid } },
        body: { type: 'object', required: ['decision'], additionalProperties: false,
          properties: { decision: { enum: ['APPROVED', 'DENIED'] } } },
      },
      preHandler: async (request) => authenticateFinance(request),
    }, async (request) => decideRefund(pool, request.params.id, request.body.decision),
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>('/gateway-purchases/:id/refund-request', {
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: uuid } },
      body: { type: 'object', required: ['reason'], additionalProperties: false,
        properties: { reason: { type: 'string', minLength: 1, maxLength: 500 } } },
    },
  }, async (request) => requestGatewayRefund(pool, request.params.id, await authenticate(request), request.body.reason));

  app.post<{ Params: { id: string }; Body: { reason: string; evidence: Record<string, unknown> } }>(
    '/gateway-purchases/:id/dispute', {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuid } },
        body: { type: 'object', required: ['reason', 'evidence'], additionalProperties: false,
          properties: { reason: { type: 'string', minLength: 1, maxLength: 500 }, evidence: { type: 'object' } } },
      },
    }, async (request) => {
      const agentId = await authenticate(request);
      return raiseGatewayDeliveryDispute(pool, request.params.id, agentId, request.body.reason, request.body.evidence);
    },
  );

  app.post<{ Params: { id: string }; Body: { decision: 'APPROVED' | 'DENIED' } }>(
    '/finance/gateway-purchases/:id/refund-decision', {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuid } },
        body: { type: 'object', required: ['decision'], additionalProperties: false,
          properties: { decision: { enum: ['APPROVED', 'DENIED'] } } },
      },
      preHandler: async (request) => authenticateFinance(request),
    }, async (request) => decideGatewayRefund(pool, request.params.id, request.body.decision),
  );

  return app;
}
