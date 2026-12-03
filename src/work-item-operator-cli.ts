import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { tokenDigest } from './payments.js';
import { operatorTokenPrefix, workItemPermissions, type WorkItemPermission } from './work-item-access.js';

function parseGrants(value: string | undefined) {
  const grants = value?.split(',') ?? [];
  if (!grants.includes('read') || !grants.every(p => workItemPermissions.includes(p as WorkItemPermission))) {
    throw new Error('Include read and choose permissions from ' + workItemPermissions.join(', '));
  }
  return [...new Set(grants)];
}

export async function manageWorkItemOperator(pool: Pool, args: string[]) {
  const [action, id, third, fourth] = args;
  if (!id || !/^[a-z][a-z0-9._-]{0,63}$/.test(id)) throw new Error('Supply a lowercase operator ID (1 to 64 characters).');
  if (action === 'create-org' && args.length === 2) {
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(id)) throw new Error('Invalid organization ID.');
    await pool.query('INSERT INTO work_item_organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
    return null;
  }
  if (action==='create-service' || action==='renew-service') {
    const create=action==='create-service';
    if(args.length!==(create?5:3))throw new Error('Use create-service ID ORG PERMISSIONS EXPIRY, or renew-service ID EXPIRY.');
    const at=create?args[4]:third;
    if(!at || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,3})?Z$/.test(at) || !Number.isFinite(Date.parse(at)) ||
      new Date(at).toISOString().slice(0,19)!==at.slice(0,19) || Date.parse(at)<=Date.now())
      throw new Error('Supply a future expiry time in UTC.');
    const secret=operatorTokenPrefix+randomBytes(32).toString('base64url'),digest=tokenDigest(secret);
    if(create) {
      const grants=parseGrants(fourth);
      if(grants.some(g=>!['read','open','collect-evidence'].includes(g)))throw new Error('Service grants allow read, open and collect-evidence only.');
      const {rowCount}=await pool.query(`INSERT INTO work_item_operators(operator_id,role,permissions,token_digest,organization_id,identity_kind,expires_at)
        SELECT $1,'operations',$2,$3,$4,'service',$5::timestamptz WHERE $5::timestamptz>clock_timestamp() ON CONFLICT(operator_id) DO NOTHING`,[id,grants,digest,third,at]);
      if(!rowCount)throw new Error('Service ID already in use or expiry passed.');
    } else {
      const {rowCount}=await pool.query(`UPDATE work_item_operators SET token_digest=$2,expires_at=$3 WHERE operator_id=$1 AND identity_kind='service'
        AND revoked_at IS NULL AND $3::timestamptz>clock_timestamp()`,[id,digest,at]);
      if(!rowCount)throw new Error('No renewable service identity found.');
    }
    return secret;
  }
  if (action === 'create' && (args.length === 4 || args.length === 5) && (third === 'operations' || third === 'finance')) {
    const grants = parseGrants(fourth);
    if(grants.includes('approve-refund') && third!=='finance')throw new Error('Refund review is reserved for a named finance user.');
    const token = operatorTokenPrefix + randomBytes(32).toString('base64url');
    const { rowCount } = await pool.query(`INSERT INTO work_item_operators(operator_id, role, permissions, token_digest, organization_id)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (operator_id) DO NOTHING`, [id, third, grants, tokenDigest(token),args[4] ?? 'legacy']);
    if (!rowCount) throw new Error('Operator ID already in use.');
    return token;
  }
  let rowCount: number | null;
  let token: string | null = null;
  if (action === 'rotate' && args.length === 2) {
    token = operatorTokenPrefix + randomBytes(32).toString('base64url');
    ({ rowCount } = await pool.query('UPDATE work_item_operators SET token_digest=$2 WHERE operator_id=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp())',
      [id, tokenDigest(token)]));
  } else if (action === 'revoke' && args.length === 2) {
    ({ rowCount } = await pool.query('UPDATE work_item_operators SET revoked_at=coalesce(revoked_at,now()) WHERE operator_id=$1', [id]));
  } else if (action === 'permissions' && args.length === 3) {
    ({ rowCount } = await pool.query('UPDATE work_item_operators SET permissions=$2 WHERE operator_id=$1 AND revoked_at IS NULL',
      [id, parseGrants(third)]));
  } else {
    throw new Error('Use create-org ORG, create ID ROLE PERMISSIONS [ORG], create-service ID ORG PERMISSIONS EXPIRY, renew-service ID EXPIRY, permissions ID PERMISSIONS, rotate ID, or revoke ID.');
  }
  if (!rowCount) throw new Error('No eligible operator found.');
  return token;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const token = await manageWorkItemOperator(pool, process.argv.slice(2));
    if (token) process.stdout.write(token + '\n');
  } catch (error) {
    // Database diagnostic details may include credential digests or connection details.
    console.error(error instanceof Error && !('code' in error) ? error.message : 'Operator database operation failed.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
