import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {Pool} from 'pg';
import {operatorTokenFormat} from './work-item-access.js';
import {receiptDigest} from './supplier-review-handoffs.js';
import {verifySupplierHandoff} from './verify-supplier-handoff.js';

// A separate analyst/archival process. No dotenv, privileged connection fallback or wallet setup.
export async function verifyReaderRole(pool:Pool) {
  const {rows:[r]}=await pool.query(`SELECT current_user AS name,
    NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication) AS limited,
    has_function_privilege(current_user,'public.read_issued_supplier_handoff(text,bigint)','EXECUTE') AS allowed,
    has_schema_privilege(current_user,'public','CREATE') OR has_database_privilege(current_user,current_database(),'CREATE') AS can_create,
    EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='public'
      AND c.relkind IN ('r','p','v','m','f') AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS can_use_business_tables,
    EXISTS(SELECT 1 FROM pg_roles parent WHERE parent.rolname<>current_user AND pg_has_role(current_user,parent.oid,'SET')) AS can_switch_role,
    EXISTS(SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace WHERE n.nspname='public' AND f.prosecdef
      AND f.oid<>'public.read_issued_supplier_handoff(text,bigint)'::regprocedure AND has_function_privilege(current_user,f.oid,'EXECUTE')) AS other_definer
    FROM pg_roles r WHERE r.rolname=current_user`);
  if(!r?.limited||!r.allowed||r.can_create||r.can_use_business_tables||r.can_switch_role||r.other_definer)throw new Error('RESTRICTED_READER_ROLE_REQUIRED');
  return {role:r.name,canReadBusinessTables:false,canWriteBusinessTables:false,canCreateInPublic:false};
}
export async function fetchRestrictedHandoff(pool:Pool,token:string,id:string,expected:string) {
  if(!operatorTokenFormat.test(token)||!/^\d{1,18}$/.test(id)||!(/^[0-9a-f]{64}$/i).test(expected))throw new Error('INVALID_READER_INPUT');
  const role=await verifyReaderRole(pool);
  const {rows:[row]}=await pool.query('SELECT public.read_issued_supplier_handoff($1,$2) AS reply',[token,id]);
  const {status,receipt,content}=row.reply;
  if(status==='unauthorized')throw new Error('READER_UNAUTHORIZED');
  if(status!=='available')throw new Error('HANDOFF_NOT_FOUND');
  const packet={receipt,content,receiptSha256:receiptDigest(receipt)};
  const proof=await verifySupplierHandoff(packet,expected);
  return {role,proof,packet};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  let pool:Pool|undefined;
  try {
    const {values}=parseArgs({options:{id:{type:'string'},'expected-receipt':{type:'string'},output:{type:'string'}}});
    const dsn=process.env.HANDOFF_READER_DATABASE_URL,token=process.env.HANDOFF_OPERATOR_TOKEN;
    if(!dsn||!token||!values.id||!values['expected-receipt']||!values.output)throw new Error('MISSING_READER_INPUT');
    pool=new Pool({connectionString:dsn,max:1,connectionTimeoutMillis:3000,statement_timeout:5000,application_name:'supplier-handoff-reader'});
    const result=await fetchRestrictedHandoff(pool,token,values.id,values['expected-receipt']);
    await writeFile(values.output,JSON.stringify(result.packet,null,2)+'\n',{flag:'wx',mode:0o600});
    console.log(JSON.stringify({verified:result.proof.verified,receiptSha256:result.proof.receiptSha256,role:result.role.role}));
  }catch(err){console.error(err instanceof Error&&/^[A-Z_]+$/.test(err.message)?err.message:'Reader unavailable or output already exists.');process.exitCode=1;}
  finally{await pool?.end();}
}
