import {decideRefund} from './refund-requests.js';
import {decideGatewayRefund} from './gateway-refund-requests.js';
import {decideGatewayDeliveryDispute} from './gateway-delivery-disputes.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { PaymentError } from './payments.js';
import { registerGatewayWorkItems } from './gateway-work-item-api.js';
import { registerTriage } from './operator-triage-api.js';
import { registerDistributions } from './distribution-review-api.js';
import { registerProcurement } from './supplier-procurement-api.js';
import { registerSupplierBilling } from './supplier-billing-api.js';
import type { WorkItemActor } from './work-item-access.js';

type Identity = Pick<WorkItemActor, 'operatorId' | 'organizationId' | 'role'>;

export function registerOperatorRoutes(app: FastifyInstance, pool: Pool,
  authenticate: (request: FastifyRequest) => Promise<WorkItemActor>) {
  app.register(async scope => {
    const identities = new WeakMap<FastifyRequest, Identity>();
    const identify = async (request: FastifyRequest) => {
      const actor = await authenticate(request);
      identities.set(request, { operatorId: actor.operatorId, organizationId: actor.organizationId, role: actor.role });
      return actor;
    };
    scope.setErrorHandler(async (error, request) => {
      if(error instanceof PaymentError && error.code==='NAMED_ORGANIZATION_IDENTITY_REQUIRED')throw error;
      if (error instanceof PaymentError && ([401,403,404].includes(error.statusCode) || ['MODEL_ADMISSION_LIMIT','MODEL_ATTEMPT_IN_PROGRESS'].includes(error.code))) {
        const identity = identities.get(request);
        const { id } = request.params as {id?:string};
        const { action } = (request.body ?? {}) as {action?:string};
        const transition = request.routeOptions.url?.endsWith('/transitions') &&
          ['assign','escalate','accept','follow-up'].includes(action ?? '');
        try {
          await pool.query(`INSERT INTO operator_access_denials
            (request_id, organization_id, operator_id, role, method, route, action, target_id, status, reason)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [request.id,identity?.organizationId,identity?.operatorId,identity?.role,request.method,
            request.routeOptions.url,transition ? action : null,id,error.statusCode,error.code]);
        } catch {
          request.log.error({event:'operator_denial_audit_unavailable', requestId:request.id},
            'Could not persist the operator access denial');
        }
      }
      throw error;
    });
    const params={type:'object',additionalProperties:false,required:['id'],properties:{id:{type:'string',format:'uuid'}}};
    const decisionBody=(choices:string[])=>({type:'object',additionalProperties:false,required:['decision'],properties:{decision:{enum:choices}}});
    const financial='/finance/operations/refund-reviews';
    for(const rail of ['base','gateway'] as const){
      scope.post<{Params:{id:string};Body:{decision:'APPROVED'|'DENIED'}}>(financial+'/'+rail+'/:id',{
        schema:{params,body:decisionBody(['APPROVED','DENIED'])}},async(req,reply)=>{
        const actor=await identify(req);reply.header('Cache-Control','no-store');
        const decide=rail==='base'?decideRefund:decideGatewayRefund;
        return decide(pool,req.params.id,req.body.decision,actor);
      });
    }
    scope.post<{Params:{id:string};Body:{decision:'REFUND'|'DISMISS'}}>(financial+'/gateway/:id/dispute',{
      schema:{params,body:decisionBody(['REFUND','DISMISS'])}},async(req,reply)=>{
      const actor=await identify(req);reply.header('Cache-Control','no-store');
      return decideGatewayDeliveryDispute(pool,req.params.id,req.body.decision,actor);
    });
    registerGatewayWorkItems(scope, pool, identify);
    registerSupplierBilling(scope, pool, identify);
    registerProcurement(scope,pool,identify);
    registerDistributions(scope,pool,identify);
    registerTriage(scope,pool,identify);
  });
}
