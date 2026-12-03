import type { FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { PaymentError, tokenDigest } from './payments.js';

export const workItemPermissions = ['read', 'open', 'collect-evidence', 'follow-up', 'assign', 'escalate', 'accept', 'approve-refund'] as const;
export type WorkItemPermission = typeof workItemPermissions[number];
export type WorkItemRole = 'operations' | 'finance';
type Access = { identityKind?: 'person'|'service'; expiresAt?:Date|null; role: WorkItemRole; organizationId: string; permissions: readonly WorkItemPermission[] };
export type WorkItemActor = Access & ({ operatorId: string; digest: Buffer } | { operatorId: null });
export function platformFinance(actor: WorkItemActor) {
  return actor.operatorId === null && actor.role === 'finance' && actor.organizationId === 'legacy';
}
export const operatorTokenPrefix = 'wop_';
export const operatorTokenFormat = /^wop_[A-Za-z0-9_-]{43}$/;

async function lookupOperator(db: Pool | PoolClient, digest: Buffer, lock: boolean) {
  const { rows: [operator] } = await db.query<Access & { operatorId: string }>(`
    SELECT operator_id AS "operatorId", organization_id AS "organizationId", role, permissions,identity_kind AS "identityKind",expires_at AS "expiresAt" FROM work_item_operators
    WHERE token_digest=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) ${lock ? 'FOR SHARE' : ''}`, [digest]);
  if (!operator) throw new PaymentError(401, 'UNAUTHORIZED');
  return operator;
}

export function workItemAuthenticator(pool: Pool, sharedRole: (request: FastifyRequest) => WorkItemRole, namedWrites: boolean) {
  return async (request: FastifyRequest): Promise<WorkItemActor> => {
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!token || !operatorTokenFormat.test(token)) {
      return { role: sharedRole(request), operatorId: null, organizationId: 'legacy', permissions: namedWrites ? ['read'] : workItemPermissions };
    }
    const digest = tokenDigest(token);
    return { ...await lookupOperator(pool, digest, false), digest };
  };
}

export function requireWorkItemPermission(actor: Access, permission: WorkItemPermission) {
  if (!actor.permissions.includes(permission)) throw new PaymentError(403, 'WORK_ITEM_PERMISSION_REQUIRED');
}

// Pin the credential and its current grants until the item and its history commit.
export async function authorizeWorkItemWrite(client: PoolClient, actor: WorkItemActor, permission: WorkItemPermission) {
  if (actor.operatorId === null) return requireWorkItemPermission(actor, permission);
  const current = await lookupOperator(client, actor.digest, true);
  if (current.operatorId !== actor.operatorId || current.role !== actor.role || current.organizationId !== actor.organizationId) {
    throw new PaymentError(401, 'UNAUTHORIZED');
  }
  requireWorkItemPermission(current, permission);
}
