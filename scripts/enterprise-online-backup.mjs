// PostgreSQL hot-backup verification using two short-lived, isolated local clusters.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { buildApp } from '../dist/src/app.js';
import { evidenceDigest } from '../dist/src/gateway-balance-evidence.js';
import {fetchRestrictedHandoff} from '../dist/src/restricted-handoff-reader.js';
import { manageWorkItemOperator } from '../dist/src/work-item-operator-cli.js';
import { seedGateway } from '../dist/src/seed.js';
import { operatorTestDatabase } from '../dist/test/operator-test-database.js';

const {values} = parseArgs({options:{output:{type:'string'}, 'pg-dump':{type:'string'}, 'pg-restore':{type:'string'}}});
if (!values.output) throw new Error('Use --output NEW_REPORT_DIRECTORY [--pg-dump PATH --pg-restore PATH].');
const out = resolve(values.output);
await mkdir(out, {recursive:false});
const privateDir = await mkdtemp(join(tmpdir(), 'agenttreasury-online-copy-'));
const archive = join(privateDir, 'private.dump');
const events = [];
const note = (step, data = {}) => events.push({utc:new Date().toISOString(), step, ...data});
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digestFile = async file => sha(await readFile(file));
const write = (name, data) => writeFile(join(out, name+'.json'), JSON.stringify(data, null, 2)+'\n', {flag:'wx'});
function invoke(program, connection, args) {
  // Do not inherit ambient database settings, service URLs or real operator tokens.
  const child = spawn(program, ['-w', '-h', connection.host, '-p', String(connection.port), '-U', connection.user, ...args],
    {stdio:['ignore','ignore','pipe'], env:{PATH:process.env.PATH, LC_ALL:'C', PGPASSWORD:connection.password}});
  let stderr = '';
  child.stderr.on('data', part => {stderr=(stderr+part).slice(-4000);});
  return new Promise((ok,fail) => {
    child.once('error', fail);
    child.once('close', (code,signal) => code===0 ? ok() : fail(new Error(program+' exited '+(code??signal)+' '+stderr)));
  });
}
async function manifest(connection) {
  if (typeof connection.release==='function') return digestTables(connection);
  const reader=await connection.connect();
  try {
    await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await reader.query("SET LOCAL TIME ZONE 'UTC'");
    return await digestTables(reader);
  } finally {
    try {await reader.query('ROLLBACK');} finally {reader.release();}
  }
}
async function digestTables(client) {
  const {rows:tables}=await client.query("SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public' ORDER BY tablename");
  const hashes={};
  for(const {tablename:t} of tables) {
    if(!/^[a-z][a-z_0-9]*$/.test(t)) throw new Error('Unexpected identifier in local fixture');
    const {rows}=await client.query('SELECT to_jsonb(t) AS row FROM public."'+t+'" t ORDER BY to_jsonb(t)::text COLLATE "C"');
    hashes[t]={rows:rows.length,sha256:evidenceDigest(rows)};
  }
  return hashes;
}
async function checkScoped(app, path, token, status, body) {
  const r=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
  assert.equal(r.statusCode,status,'HTTP '+r.statusCode+' for '+path);
  return r.json();
}
const uri='/finance/operations/supplier-billing';
let source,target,sourceApp,restoredApp,restored,broken,exporter,restrictedRestore;
try {
  source=await operatorTestDatabase();
  target=await operatorTestDatabase();
  const sourceConfig=source.pool.options,targetConfig=target.pool.options;
  assert.equal(sourceConfig.host,'127.0.0.1');assert.equal(targetConfig.host,'127.0.0.1');
  assert.notEqual(sourceConfig.port,targetConfig.port);
  const srcReaderPassword=randomUUID(),dstReaderPassword=randomUUID();
  // Database-local grants are dumped. Cluster login secrets are independently provisioned on both ends.
  await source.pool.query("CREATE ROLE logical_reader LOGIN PASSWORD '"+srcReaderPassword+"'");
  await target.pool.query("CREATE ROLE logical_reader LOGIN PASSWORD '"+dstReaderPassword+"'");
  await source.pool.query('GRANT EXECUTE ON FUNCTION public.read_issued_supplier_handoff(text,bigint) TO logical_reader');
  sourceApp=buildApp(source.pool,false,undefined,randomUUID(),false,randomUUID());
  const credentials={};
  for(const org of ['backup-north','backup-south']) {
    await manageWorkItemOperator(source.pool,['create-org',org]);
    credentials[org]=await manageWorkItemOperator(source.pool,['create',org+'-staff','finance','read,open,accept,collect-evidence,follow-up,escalate',org]);
  }
  const identity={origin:'https://backup.invalid',payer:'0x'+'1'.repeat(40),recipient:'0x'+'2'.repeat(40)};
  const seed=await seedGateway(source.pool,{...identity,organizationId:'backup-north'});
  await seedGateway(source.pool,{...identity,organizationId:'backup-south'});
  const termPath=uri+'/merchants/'+seed.merchantId+'/terms',north=credentials['backup-north'],south=credentials['backup-south'];
  const term={version:'before',basis:'metered-usage',unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00Z',
    meter:{unit:'input-token',perQuantity:'1000',rounding:'up-per-request'},clause:'Charge one atomic USDC for each input token in this request.'};
  term.source={reference:'archive/initial',text:term.clause};
  await checkScoped(sourceApp,termPath,north,201,term);
  const ref=uri+'/merchants/'+seed.merchantId+'/terms/before/source';
  await checkScoped(sourceApp,ref,north,200);await checkScoped(sourceApp,ref,south,404);
  const purchaseId=randomUUID(),nonce='0x'+'a'.repeat(64);
  await source.pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://backup.invalid/trace',$2,$3,$4,1000,$5,$6,'2025-01-20','spent','2025-01-20T00:00:00Z')`,[purchaseId,nonce,identity.payer,identity.recipient,seed.merchantId,seed.taskId]);
  await source.pool.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,1000,$4)',[purchaseId,randomUUID(),nonce,'2025-01-20T00:00:00Z']);
  for(const party of ['buyer','merchant']){
    await checkScoped(sourceApp,uri+'/merchants/'+seed.merchantId+'/quantity-readings',north,201,{requestId:purchaseId,party,revision:1,
      unit:'input-token',coverage:'complete',sourceRef:party+'/backup-export',observedAt:'2025-01-21T00:00:00Z',entries:[{key:'original',quantity:'1000'}]});
  }
  const statement=await checkScoped(sourceApp,uri+'/merchants/'+seed.merchantId+'/statements',north,201,
    {reference:'backup-fixture',version:'before',start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',lines:[{requestId:purchaseId,lineId:'l1',amount:'2000',units:1000}]});
  assert.deepEqual([statement.review.report.items[0].expected,statement.review.report.items[0].status],['1000','overbilled']);
  await checkScoped(sourceApp,uri+'/statements/'+statement.id+'/reviews/'+statement.review.id+'/items/'+purchaseId+'/decisions',north,201,{action:'escalate',reason:'Independent finance review of the archived charge.'});
  const handoffPath=uri+'/statements/'+statement.id+'/reviews/'+statement.review.id+'/items/'+purchaseId+'/handoffs';
  const issued=await checkScoped(sourceApp,handoffPath,north,201,{attempt:'backup-receipt'});
  exporter=await source.pool.connect();
  await exporter.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await exporter.query("SET LOCAL TIME ZONE 'UTC'");
  const snapshot=(await exporter.query('SELECT pg_export_snapshot() AS id')).rows[0].id;
  assert.match(snapshot,/^[\da-f]+-[\da-f]+-\d+$/i);
  note('consistent-snapshot-exported');
  const start=performance.now();
  // pg_dump waits on this table lock while the second application transaction commits.
  const blocker=await source.pool.connect();
  let dump;
  try {
    await blocker.query('BEGIN');await blocker.query('LOCK TABLE public.supplier_party_replies IN ACCESS EXCLUSIVE MODE');
    dump=invoke(values['pg-dump']??'pg_dump',sourceConfig,['--format=custom','--compress=0','--no-owner','--snapshot='+snapshot,'--file',archive,sourceConfig.database]);
    // Attach both handlers immediately so an early executable error is always handled.
    let earlyError;dump.catch(e=>{earlyError=e;});
    let waiting=false;
    for(let i=0;i<160&&!waiting;i++) {
      if(earlyError) throw earlyError;
      const q=await source.pool.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='pg_dump' AND wait_event_type='Lock') AS waiting");
      waiting=q.rows[0].waiting;
      if(!waiting) await new Promise(done=>setTimeout(done,25));
    }
    assert.ok(waiting,'Could not observe a real, in-progress pg_dump lock wait');
    await checkScoped(sourceApp,termPath,north,201,{...term,version:'after',effectiveFrom:'2025-02-01T00:00:00Z'});
    note('application-write-committed-while-dump-running',{marker:'after',dumpLockWaitObserved:true});
  } finally {
    await blocker.query('ROLLBACK');blocker.release();
    if(dump)await dump;
  }
  await chmod(archive,0o600);
  const dumpMs=Math.round(performance.now()-start);
  const before=await manifest(exporter);
  await exporter.query('COMMIT');exporter.release();exporter=undefined;
  const sourceAfter=await manifest(source.pool);
  assert.equal(sourceAfter.supplier_billing_terms.rows,before.supplier_billing_terms.rows+1);
  const archiveSha=await digestFile(archive);const bytes=(await readFile(archive)).length;
  note('dump-complete',{bytes,sha256:archiveSha,dumpMs});
  const damaged=join(privateDir,'truncated.dump');
  await writeFile(damaged,(await readFile(archive)).subarray(0,Math.floor(bytes/2)),{mode:0o600});
  async function restore(file, expected, name) {
    if(await digestFile(file)!==expected)throw new Error('Backup digest mismatch');
    return invoke(values['pg-restore']??'pg_restore',targetConfig,['--single-transaction','--exit-on-error','--no-owner','--dbname',name,file]);
  }
  await target.pool.query('CREATE DATABASE restore_drill TEMPLATE template0');
  await target.pool.query('CREATE DATABASE restore_collision TEMPLATE template0');
  const {host,port,user,password}=targetConfig;
  restored=new Pool({host,port,user,password,database:'restore_drill'});
  broken=new Pool({host,port,user,password,database:'restore_collision'});
  await assert.rejects(restore(damaged,archiveSha,'restore_drill'),/Backup digest mismatch/);
  assert.deepEqual(await manifest(restored),{});note('damaged-archive-refused-before-restore');
  await broken.query('CREATE TABLE supplier_statements (fixture_marker integer)');
  await assert.rejects(restore(archive,archiveSha,'restore_collision'),/already exists/);
  assert.deepEqual(Object.keys(await manifest(broken)),['supplier_statements']);note('schema-collision-rolled-back-atomically');
  const restoreAt=performance.now();await restore(archive,archiveSha,'restore_drill');
  const restoreMs=Math.round(performance.now()-restoreAt);
  const after=await manifest(restored);
  assert.deepEqual(after,before);note('every-table-matched-exported-snapshot',{restoreMs});
  restoredApp=buildApp(restored,false,undefined,randomUUID(),false,randomUUID());
  const doc=await checkScoped(restoredApp,ref,north,200);assert.equal(doc.document.text,term.clause);
  await checkScoped(restoredApp,ref,south,404);
  await checkScoped(restoredApp,uri+'/merchants/'+seed.merchantId+'/terms/after/source',north,404);
  const cash=await checkScoped(restoredApp,uri+'/spending?from=2025-01-01&until=2025-02-01',north,200);assert.equal(cash.totals.netPosted,'1000');
  await checkScoped(restoredApp,termPath,north,201,{...term,version:'post-recovery',effectiveFrom:'2025-03-01T00:00:00Z'});
  restrictedRestore=new Pool({host,port,user:'logical_reader',password:dstReaderPassword,database:'restore_drill'});
  const pinned=await fetchRestrictedHandoff(restrictedRestore,north,issued.receipt.id,issued.receiptSha256);
  assert.equal(pinned.proof.externallyPinned,true);
  await assert.rejects(fetchRestrictedHandoff(restrictedRestore,south,issued.receipt.id,issued.receiptSha256),/HANDOFF_NOT_FOUND/);
  const acl=await restored.query(`SELECT EXISTS(SELECT 1 FROM pg_proc p,LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='public.read_issued_supplier_handoff(text,bigint)'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute`);
  assert.equal(acl.rows[0].public_execute,false);
  note('database-acls-survived',{publicExecute:false,restrictedRole:pinned.role.role,directTableAccess:pinned.role.canReadBusinessTables,secretProvisionedSeparately:true});
  note('restored-service-read-and-write-verified',{foreignResponse:404,postedUnits:'1000',newVersion:'post-recovery'});
  await write('table-comparison',{snapshot:before,restored:after,sourceAfter:sourceAfter.supplier_billing_terms});
  await write('report',{status:'passed',mode:'local synthetic two-cluster logical backup',dumpMs,restoreMs,archiveBytes:bytes,archiveSha256:archiveSha,tableCount:Object.keys(before).length,
    populatedTables:Object.values(before).filter(t=>t.rows>0).length,events,limits:['Database-local logical data, schema and app access only.','No replica, WAL point-in-time recovery, external object store, production data or production disaster recovery time.','Archive contains disposable credentials and is deleted locally. Only hashes and counts are published.']});
  console.log('Online logical backup and independent restore passed for '+Object.keys(before).length+' tables.');
} catch(error) {
  await write('failure',{events,error:String(error.message).replace(/wop_[\w-]+/g,'[credential]').slice(0,2000)});
  throw error;
} finally {
  if(exporter){await exporter.query('ROLLBACK').catch(()=>{});exporter.release();}
  if(restoredApp)await restoredApp.close();if(sourceApp)await sourceApp.close();
  if(restrictedRestore)await restrictedRestore.end();
  if(restored)await restored.end();if(broken)await broken.end();
  if(target)await target.close();if(source)await source.close();
  await rm(privateDir,{recursive:true,force:true});
}
