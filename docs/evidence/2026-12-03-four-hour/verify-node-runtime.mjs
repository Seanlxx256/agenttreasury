// A Docker-free check of the shipped file layout on macOS and the pinned Node 22 binary.
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {cp,mkdir,open,stat,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs,promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
const run=promisify(execFile),{values}=parseArgs({options:{project:{type:'string'},runtime:{type:'string'},output:{type:'string'},cache:{type:'string'},npm:{type:'string'}}});
const {project,runtime,output,cache,npm}=values;assert.ok(project&&runtime&&output&&cache&&npm);
await mkdir(runtime,{recursive:false});await mkdir(output,{recursive:false});
for(const f of ['package.json','package-lock.json','db','console','dist/src'])
  {await mkdir(f==='dist/src'?join(runtime,'dist'):runtime,{recursive:true});await cp(join(project,f),join(runtime,f),{recursive:true,errorOnExist:true,force:false});}
const env={PATH:process.env.PATH,TMPDIR:process.env.TMPDIR??'/private/tmp',npm_config_userconfig:'/dev/null'};
const {stdout:install}=await run(process.execPath,[npm,'ci','--omit=dev','--offline','--cache',cache,'--registry=https://registry.npmjs.org','--replace-registry-host=always','--no-audit','--fund=false'],{cwd:runtime,env,timeout:90000});
assert.equal(await stat(join(runtime,'dist/test')).then(()=>true,()=>false),false);
// TypeScript is also a production peer via the locked viem dependency tree.
for(const devOnly of ['embedded-postgres','@types/node','@types/pg'])
  assert.equal(await stat(join(runtime,'node_modules',devOnly)).then(()=>true,()=>false),false);
const moduleAt=(root,name)=>import(pathToFileURL(join(root,name)).href),{operatorTestDatabase}=await moduleAt(project,'dist/test/operator-test-database.js');
const {seedGateway}=await moduleAt(runtime,'dist/src/seed.js');
const db=await operatorTestDatabase(),{Pool}=await moduleAt(project,'node_modules/pg/esm/index.mjs');
let pool,server,closed,phase='database',errorCount=0;const events=[];
const note=(step,data={})=>events.push({utc:new Date().toISOString(),step,...data});
async function cmd(args,extra={}){return (await run(process.execPath,args,{cwd:runtime,env:{...env,...extra},timeout:15000,maxBuffer:2*1024*1024})).stdout.trim();}
try{
  await db.pool.query('CREATE DATABASE runtime_trial TEMPLATE template0');
  const {host,port,user,password}=db.pool.options,url=new URL('postgresql://127.0.0.1/runtime_trial');
  url.port=String(port);url.username=user;url.password=password;
  const conf={DATABASE_URL:url.href},secured={IDENTITY_RECOVERY_DATABASE_URL:url.href};
  await cmd(['dist/src/migrate.js'],conf);pool=new Pool({host,port,user,password,database:'runtime_trial'});
  const version=(await pool.query('SELECT max(version)::int AS value FROM schema_migrations')).rows[0].value;
  assert.equal(version,68);note('packaged-migration-from-empty-database',{version});
  async function operator(org) {
    await cmd(['dist/src/work-item-operator-cli.js','create-org',org],conf);
    const token=await cmd(['dist/src/work-item-operator-cli.js','create',org+'-audit','finance','read,open,accept,collect-evidence,follow-up',org],conf);
    const data=await seedGateway(pool,{origin:'https://shipping.invalid',payer:'0x'+'1'.repeat(40),recipient:'0x'+'2'.repeat(40),organizationId:org});
    return {token,taskId:data.taskId,merchantId:data.merchantId};
  }
  const a=await operator('ship-north'),b=await operator('ship-south');
  const checkpoint=join(runtime,'directory-checkpoint.json');
  const capture=JSON.parse(await cmd(['dist/src/operator-recovery-checkpoint.js','capture','--output',checkpoint],secured));
  const probe=createServer();await new Promise((ok,fail)=>{probe.once('error',fail);probe.listen(0,'127.0.0.1',ok);});
  const httpPort=probe.address().port;await new Promise(ok=>probe.close(ok));
  phase='server-start';server=spawn(process.execPath,['dist/src/server.js'],{cwd:runtime,env:{...env,...conf,NODE_ENV:'production',HOST:'127.0.0.1',PORT:String(httpPort),
    WORK_ITEM_REQUIRE_NAMED_WRITES:'true',FINANCE_APPROVAL_TOKEN:randomUUID(),GATEWAY_OPERATIONS_TOKEN:randomUUID(),OPERATOR_RECOVERY_REQUIRED_PIN:capture.sha256},stdio:['ignore','pipe','pipe']});
  closed=new Promise(ok=>server.once('exit',(code,signal)=>ok({code,signal})));server.stdout.resume();server.stderr.on('data',chunk=>{errorCount+=chunk.length;});
  const origin='http://127.0.0.1:'+httpPort;
  let live=false;for(let i=0;i<100&&!live;i++){live=await fetch(origin+'/health/live').then(r=>r.ok,()=>false);if(!live)await delay(75);}
  assert.ok(live);const send=async(path,token,body,code)=>{
    const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(3000)});
    assert.equal(r.status,code,path);const t=await r.text();return r.headers.get('content-type')?.includes('application/json')?JSON.parse(t):t;
  };
  phase='pinned-cutover';await send('/health/ready',a.token,undefined,503);await send('/finance/session',a.token,undefined,503);
  const args=['dist/src/operator-recovery-checkpoint.js','apply','--input',checkpoint,'--expected-sha256',capture.sha256,'--not-before',capture.capturedAt];
  const applied=JSON.parse(await cmd(args,secured));assert.equal(applied.unchanged,2);assert.deepEqual(applied.disable,[]);
  await send('/health/ready',a.token,undefined,200);note('pinned-off-until-current-directory',{preReady:503,preBusiness:503,postReady:200});
  const page=await send('/finance',a.token,undefined,200);assert.ok(page.includes('supplier-statements'));
  const base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+a.merchantId,id=randomUUID();
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,payer,recipient,nonce,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://shipping.invalid/input',$2,$3,$4,2,$5,$6,'2025-01-15','reserved','2025-01-15')`,[id,'0x'+'1'.repeat(40),'0x'+'2'.repeat(40),'0x'+'5'.repeat(64),a.merchantId,a.taskId]);
  phase='packaged-fee';const terms={version:'archive',basis:'metered-usage',unitPrice:'2',effectiveFrom:'2025-01-01T00:00:00Z',
    clause:'Two atomic USDC for each thousand input units, round up.',meter:{unit:'input-token',perQuantity:'1000',rounding:'up-per-request'}};
  await send(vendor+'/terms',a.token,terms,201);
  for(const party of ['buyer','merchant'])await send(vendor+'/quantity-readings',a.token,{requestId:id,party,revision:1,coverage:'complete',unit:'input-token',sourceRef:party+'/token-report',
    observedAt:'2025-01-16T00:00:00Z',entries:[{key:'first',quantity:'1250'}]},201);
  const bill=await send(vendor+'/statements',a.token,{reference:'runtime',version:'archive',start:terms.effectiveFrom,end:'2025-02-01T00:00:00Z',lines:[{requestId:id,lineId:'l',units:1250,amount:'4'}]},201);
  const item=bill.review.report.items[0];assert.deepEqual([item.expected,item.billed,item.status],['3','4','overbilled']);
  const line=base+'/statements/'+bill.id+'/reviews/'+bill.review.id+'/items/'+id;
  const issue=await send(line+'/handoffs',a.token,{attempt:'shipped-fee'},201);
  const packet=await send(base+'/handoffs/'+issue.receipt.id,a.token,undefined,200);
  await send(base+'/handoffs/'+issue.receipt.id,b.token,undefined,404);
  const path=join(output,'runtime-handoff.json');await writeFile(path,JSON.stringify(packet,null,2)+'\n',{flag:'wx'});
  const verified=JSON.parse(await cmd(['dist/src/verify-supplier-handoff.js','--input',path,'--expected-receipt',issue.receiptSha256]));
  assert.equal(verified.verifiedSourceRecords,2);assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,0);
  note('actual-shipped-api-and-cli',{expectedAtomic:'3',billedAtomic:'4',foreignReadStatus:404,verifiedSourceRecords:2,receiptSha256:issue.receiptSha256});
  phase='shutdown';server.kill('SIGTERM');const stopped=await closed;assert.deepEqual(stopped,{code:0,signal:null});server=null;
  const report={passed:true,node:process.version,scope:'Production dependency layout and actual entry points on local macOS. No container daemon, Linux hosting, external service or signer.',
    installSummary:install.trim(),recordedStderrBytes:errorCount,financialPostings:0,events,cleanExit:stopped};
  await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log('Production-only Node package, empty migration, real HTTP, scoped handoff and graceful shutdown passed.');
}catch(e){await writeFile(join(output,'failure.json'),JSON.stringify({phase,error:String(e.message).replace(/wop_[a-zA-Z0-9_-]{40,}/g,'[redacted]').slice(0,700),events},null,2)+'\n',{flag:'wx'});throw Error('Packaged runtime failed at '+phase);}
finally{if(server){server.kill('SIGTERM');await closed;}await pool?.end();await db.close();}
