import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Pool} from 'pg';
import {buildApp} from '../src/app.js';
import {migrate,schemaVersion} from '../src/migrate.js';
import {seedGateway} from '../src/seed.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('two concurrent upgrades preserve pre-queue decisions, historical attribution and named organization access',async t=>{
  const server=await operatorTestDatabase();
  await server.pool.query('CREATE DATABASE historical_enterprise TEMPLATE template0');
  const {host,port,user,password}=server.pool.options;
  const pool=new Pool({host,port,user,password,database:'historical_enterprise'});
  const app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await pool.end();await server.close();});
  const directory=new URL('../../db/',import.meta.url);
  const old=(await readdir(directory)).filter(f=>/^\d{3}.*\.sql$/.test(f)&&Number(f.slice(0,3))<=48).sort();
  assert.equal(old.length,48);
  await pool.query('CREATE TABLE schema_migrations(version integer PRIMARY KEY)');
  for(const f of old){
    await pool.query(await readFile(new URL(f,directory),'utf8'));
    await pool.query('INSERT INTO schema_migrations VALUES($1)',[Number(f.slice(0,3))]);
  }
  await manageWorkItemOperator(pool,['create-org','upgrade-north']);
  await manageWorkItemOperator(pool,['create-org','upgrade-south']);
  const north=await manageWorkItemOperator(pool,['create','old-finance','finance','read,open,accept','upgrade-north']);
  const south=await manageWorkItemOperator(pool,['create','unrelated-finance','finance','read,open,accept','upgrade-south']);
  const merchant=await seedGateway(pool,{origin:'https://historical.invalid',payer:'0x'+'1'.repeat(40),recipient:'0x'+'2'.repeat(40),organizationId:'upgrade-north'});
  const k=['upgrade-north',merchant.merchantId],requestId=randomUUID();
  await pool.query("INSERT INTO supplier_billing_terms(organization_id,merchant_id,version,basis,unit_price,effective_from,clause) VALUES($1,$2,'v1','execution',1000,'2025-01-01','Pay per job.')",k);
  const statement=(await pool.query(`INSERT INTO supplier_statements(organization_id,merchant_id,reference,period_start,period_end,version,content_hash,lines)
    VALUES($1,$2,'old-invoice','2025-01-01','2025-02-01','v1','old-immutable-digest','[]') RETURNING id::text`,k)).rows[0].id;
  const review=(await pool.query(`INSERT INTO supplier_statement_reviews(statement_id,evidence_hash,report,recorded_by,created_at)
    VALUES($1,'old-evidence',$2,'old-finance','2025-03-01T00:00:00Z') RETURNING id::text`,[statement,JSON.stringify({items:[{requestId,purchase:null}]})])).rows[0].id;
  await pool.query(`INSERT INTO supplier_statement_decisions(review_id,request_id,action,reason,operator_id,role,created_at)
    VALUES($1,$2,'escalate','Original invoice dispute','old-finance','finance','2025-03-02T12:00:00Z'),
      ($1,$2,'inquire','Need the contract amendment','old-finance','finance','2025-03-01T12:00:00Z')`,[review,requestId]);
  await Promise.all([migrate(pool),migrate(pool)]);
  const versions=(await pool.query('SELECT count(*)::int AS n,max(version) AS head FROM schema_migrations')).rows[0];
  assert.deepEqual(versions,{n:schemaVersion,head:schemaVersion});
  const {rows:[item]}=await pool.query('SELECT id::text,priority,status,assignee_id FROM supplier_fee_cases');
  assert.equal(item.status,'open');assert.equal(item.priority,'normal');assert.equal(item.assignee_id,null);
  const {rows:[terms]}=await pool.query('SELECT qualifications,source_document FROM supplier_billing_terms');
  assert.deepEqual(terms,{qualifications:[],source_document:null});
  const {rows:[capture]}=await pool.query('SELECT review_id::text,captured_by,captured_at FROM supplier_review_captures');
  assert.equal(capture.review_id,review);assert.equal(capture.captured_by,'old-finance');assert.equal(capture.captured_at.toISOString(),'2025-03-01T00:00:00.000Z');
  const route='/finance/operations/supplier-billing/cases/'+item.id;
  const get=async(path:string,token:string|null,status:number)=>{
    const r=await app.inject({url:route+path,headers:{authorization:'Bearer '+token}});assert.equal(r.statusCode,status,r.body.slice(0,350));return r.json();
  };
  const events=await get('/events',north,200);
  assert.equal(events.items.length,1);assert.equal(events.items[0].action,'imported-escalation');assert.equal(events.items[0].role,'migration');
  assert.equal(events.items[0].operatorId,null);assert.equal(events.items[0].reviewId,review);
  const decisions=await get('/decisions',north,200);assert.equal(decisions.items.length,2);
  const original=decisions.items.find((e:{action:string})=>e.action==='escalate');
  assert.equal(original.operatorId,'old-finance');assert.equal(original.createdAt,'2025-03-02T12:00:00.000Z');
  await get('/decisions',south,404);await get('/events',south,404);
  for(let i=2;i<=112;i++) await pool.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id)
    VALUES($1,$2,'follow-up','Fixture follow-up','finance','old-finance',$3)`,[item.id,i,review]);
  const fetched:number[]=[];let before:string|null=null;
  do {
    const page=await get('/events'+(before?'?before='+before:''),north,200);
    fetched.push(...page.items.map((e:{version:number})=>e.version));before=page.nextBefore;
  }while(before!==null);
  assert.deepEqual(fetched,Array.from({length:112},(_,i)=>112-i));
  await migrate(pool);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM supplier_fee_cases')).rows[0].n,1);
  assert.deepEqual((await pool.query("SELECT identity_kind,expires_at FROM work_item_operators WHERE operator_id='old-finance'")).rows[0],{identity_kind:'person',expires_at:null});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM operator_credential_events')).rows[0].n,0);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_payment_journal')).rows[0].n,0);
});
