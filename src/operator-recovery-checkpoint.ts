import {readFile,stat,writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {Pool,type PoolClient} from 'pg';
import {transaction} from './db.js';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {workItemPermissions} from './work-item-access.js';

type Principal={id:string;organization:string;kind:'person'|'service';role:'operations'|'finance';permissions:string[];
  expiresAt:string|null;revoked:boolean;credentialFingerprint:string};
export type IdentityCheckpoint={format:'agenttreasury.identity-recovery.v1';deployment:string;capturedAt:string;principals:Principal[]};
type Action={id:string;organization:string;reason:string};
const limit=30000;
const toUtc=(d:Date|string)=>new Date(d).toISOString();
function isUtc(input:unknown):input is string {
  return typeof input==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input)&&Number.isFinite(Date.parse(input))&&toUtc(input)===input;
}
async function deployment(client:PoolClient) {
  const {rows:[r]}=await client.query('SELECT deployment_id::text AS id,transaction_timestamp() AS now FROM operator_recovery_lineage WHERE singleton');
  if(!r)throw Error('RECOVERY_LINEAGE_MISSING');
  return {id:r.id as string,now:toUtc(r.now)};
}
async function currentPrincipals(client:PoolClient) {
  const {rows}=await client.query(`SELECT o.operator_id AS id,o.organization_id AS organization,o.identity_kind AS kind,o.role,
    ARRAY(SELECT DISTINCT g COLLATE "C" FROM unnest(o.permissions) AS g ORDER BY 1) AS permissions,
    o.expires_at AS "expiresAt",(o.revoked_at IS NOT NULL) AS revoked,
    encode(sha256(o.token_digest||uuid_send(l.deployment_id)),'hex') AS "credentialFingerprint"
    FROM work_item_operators o CROSS JOIN operator_recovery_lineage l ORDER BY o.operator_id COLLATE "C" LIMIT $1`,[limit+1]);
  if(rows.length>limit)throw Error('RECOVERY_DIRECTORY_TOO_LARGE');
  return rows.map(p=>({...p,expiresAt:p.expiresAt?toUtc(p.expiresAt):null})) as Principal[];
}
export async function captureIdentityCheckpoint(pool:Pool):Promise<IdentityCheckpoint> {
  return transaction(pool,async client=>{
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const {id,now}=await deployment(client);
    return {format:'agenttreasury.identity-recovery.v1',deployment:id,capturedAt:now,principals:await currentPrincipals(client)};
  });
}
function validate(packet:IdentityCheckpoint,expected:string,notBefore:string) {
  if(!/^[a-f0-9]{64}$/.test(expected)||evidenceDigest(packet)!==expected)throw Error('RECOVERY_PIN_MISMATCH');
  if(!isUtc(notBefore)||!isUtc(packet.capturedAt)||packet.capturedAt<notBefore)throw Error('RECOVERY_CHECKPOINT_TOO_OLD');
  if(packet.format!=='agenttreasury.identity-recovery.v1'||!Array.isArray(packet.principals)||packet.principals.length>limit)throw Error('RECOVERY_CHECKPOINT_INVALID');
  const identity=/^[a-z][a-z0-9._-]{0,63}$/;
  let prev='';
  for(const p of packet.principals){
    if(!p||!identity.test(p.id)||p.id<=prev||!identity.test(p.organization)||!['person','service'].includes(p.kind)||!['operations','finance'].includes(p.role)||
      typeof p.revoked!=='boolean'||!/^[a-f0-9]{64}$/.test(p.credentialFingerprint)||!(p.expiresAt===null||isUtc(p.expiresAt))||
      !Array.isArray(p.permissions)||!p.permissions.includes('read')||p.permissions.some(g=>!workItemPermissions.some(permission=>permission===g)))throw Error('RECOVERY_PRINCIPAL_INVALID');
    prev=p.id;
  }
}
function reason(target:Principal,reference:Principal|undefined) {
  if(!reference)return 'missing-from-authoritative-directory';
  if(target.organization!==reference.organization||target.kind!==reference.kind)return 'identity-scope-changed';
  if(reference.revoked)return 'revoked-at-source';
  if(target.credentialFingerprint!==reference.credentialFingerprint)return 'credential-rotated';
  if(target.role!==reference.role||target.permissions.some(g=>!reference.permissions.includes(g)))return 'restored-grants-exceed-reference';
  if(reference.expiresAt&&(!target.expiresAt||target.expiresAt>reference.expiresAt))return 'restored-lifetime-exceeds-reference';
  return null;
}
export async function reconcileRestoredIdentities(pool:Pool,packet:IdentityCheckpoint,expected:string,notBefore:string,apply:boolean) {
  validate(packet,expected,notBefore);
  return transaction(pool,async client=>{
    if(apply)await client.query('LOCK TABLE operator_recovery_applications,work_item_operators IN SHARE ROW EXCLUSIVE MODE');
    else await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const lineage=await deployment(client);
    if(lineage.id!==packet.deployment)throw Error('RECOVERY_DEPLOYMENT_MISMATCH');
    if(packet.capturedAt>lineage.now)throw Error('RECOVERY_CHECKPOINT_IN_FUTURE');
    const {rows:[latest]}=await client.query('SELECT checkpoint_sha256 AS pin,captured_at AS at FROM operator_recovery_applications ORDER BY captured_at DESC,id DESC LIMIT 1');
    if(latest&&(toUtc(latest.at)>packet.capturedAt||(toUtc(latest.at)===packet.capturedAt&&latest.pin!==expected)))throw Error('RECOVERY_CHECKPOINT_ROLLBACK');
    const source=new Map(packet.principals.map(p=>[p.id,p]));
    const current=await currentPrincipals(client),missing=new Set(source.keys()),disable:Action[]=[];
    let alreadyDisabled=0,unchanged=0;
    for(const p of current){
      missing.delete(p.id);
      if(p.revoked){alreadyDisabled++;continue;}
      const cause=reason(p,source.get(p.id));
      if(cause)disable.push({id:p.id,organization:p.organization,reason:cause});else unchanged++;
    }
    const repeated=latest?.pin===expected;
    if(apply&&repeated&&disable.length)throw Error('RECOVERY_TARGET_CHANGED_SINCE_APPLICATION');
    if(apply&&!repeated){
      if(disable.length){
        const update=await client.query('UPDATE work_item_operators SET revoked_at=clock_timestamp() WHERE operator_id=ANY($1::text[]) AND revoked_at IS NULL',[disable.map(d=>d.id)]);
        if(update.rowCount!==disable.length)throw Error('RECOVERY_CONCURRENT_DIRECTORY_CHANGE');
      }
      await client.query('INSERT INTO operator_recovery_applications(checkpoint_sha256,captured_at,threshold_at,newly_disabled) VALUES($1,$2,$3,$4)',
        [expected,packet.capturedAt,notBefore,JSON.stringify(disable)]);
    }
    return {mode:apply?'applied':'preview',checkpointSha256:expected,capturedAt:packet.capturedAt,notBefore,deployment:lineage.id,
      repeated:Boolean(repeated),unchanged,alreadyDisabled,referenceOnly:[...missing].sort(),disable,
      scope:'Named work-item identities only. No credential is restored, issued, granted or reactivated. Shared legacy access and infrastructure secrets require separate cutover controls.'};
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  let pool:Pool|undefined;
  try{
    const {positionals,values}=parseArgs({allowPositionals:true,options:{input:{type:'string'},output:{type:'string'},'expected-sha256':{type:'string'},'not-before':{type:'string'}}});
    const [action]=positionals;
    if(positionals.length!==1||!['capture','preview','apply'].includes(action??'')||!process.env.IDENTITY_RECOVERY_DATABASE_URL)throw Error('RECOVERY_COMMAND_INVALID');
    pool=new Pool({connectionString:process.env.IDENTITY_RECOVERY_DATABASE_URL,max:1,connectionTimeoutMillis:5000,statement_timeout:30000,application_name:'operator-identity-recovery'});
    if(action==='capture'){
      if(!values.output)throw Error('RECOVERY_OUTPUT_REQUIRED');
      const packet=await captureIdentityCheckpoint(pool);
      await writeFile(values.output,JSON.stringify(packet,null,2)+'\n',{flag:'wx',mode:0o600});
      console.log(JSON.stringify({deployment:packet.deployment,capturedAt:packet.capturedAt,principals:packet.principals.length,sha256:evidenceDigest(packet)}));
    }else{
      if(!values.input||!values['expected-sha256']||!values['not-before'])throw Error('RECOVERY_INPUT_REQUIRED');
      if((await stat(values.input)).size>32*1024*1024)throw Error('RECOVERY_DIRECTORY_TOO_LARGE');
      const result=await reconcileRestoredIdentities(pool,JSON.parse(await readFile(values.input,'utf8')),values['expected-sha256'],values['not-before'],action==='apply');
      console.log(JSON.stringify(result,null,2));
    }
  }catch(e){console.error(e instanceof Error&&/^[A-Z_]+$/.test(e.message)?e.message:'Identity recovery failed. Check the database, source file and trusted checkpoint.');process.exitCode=1;}
  finally{await pool?.end();}
}
