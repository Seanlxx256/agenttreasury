// Exercise two test organizations over a real loopback HTTP server and disposable PostgreSQL.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {buildApp} from '../dist/src/app.js';
import {verifySupplierHandoff} from '../dist/src/verify-supplier-handoff.js';
import {seedGateway} from '../dist/src/seed.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {captureIdentityCheckpoint,reconcileRestoredIdentities} from '../dist/src/operator-recovery-checkpoint.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';

const {values}=parseArgs({options:{seconds:{type:'string'},'interval-ms':{type:'string'},output:{type:'string'},profile:{type:'string',default:'core'}}});
const seconds=Number(values.seconds),interval=Number(values['interval-ms'] ?? 15000);
if(!Number.isInteger(seconds)||seconds<1||seconds>14400||!Number.isInteger(interval)||interval<200||interval>60000||!values.output)throw new Error('Supply --seconds 1..14400 --interval-ms 200..60000 --output NEW_DIRECTORY');
if(!['core','enterprise','handoff','metered'].includes(values.profile))throw new Error('Choose core, enterprise, handoff or metered profile.');
const metered=values.profile==='metered',handoff=metered||values.profile==='handoff',enterprise=values.profile!=='core';
const dir=resolve(values.output);await mkdir(dir,{recursive:false});
const samples=await open(join(dir,'samples.jsonl'),'wx');
const code={};
for(const file of ['app','supplier-billing','supplier-billing-store','supplier-billing-api','supplier-fee-investigation','operator-advisory-runs','operator-model-admission','operator-routes','migrate','operator-triage','organization-spend','work-item-access','operator-triage-api','supplier-review-handoffs','verify-supplier-handoff','billing-agreement-source','supplier-party-replies','metered-fees','operator-recovery-checkpoint']) {
  code[file]=createHash('sha256').update(await readFile(new URL('../dist/src/'+file+'.js',import.meta.url))).digest('hex');
}
await writeFile(join(dir,'settings.json'),JSON.stringify({scope:'Disposable synthetic, no chain or model traffic',start:new Date().toISOString(),profile:values.profile,seconds,interval,node:process.version,compiledSha256:code},null,2)+'\n',{flag:'wx'});
const db=await operatorTestDatabase(),{pool}=db;
let pin;
const makeApp=()=>buildApp(pool,false,undefined,randomUUID(),false,randomUUID(),undefined,pin);
let app=makeApp();
const controller=new AbortController(),interrupt=()=>controller.abort();
process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt);
const times=[],errors=[],rss=[];let rounds=0,requests=0,firstPacket=null;const restarts=[];
try{
  const origin=await app.listen({host:'127.0.0.1',port:0}),payer='0x'+'4'.repeat(40),recipient='0x'+'5'.repeat(40);
  async function org(id){
    await manageWorkItemOperator(pool,['create-org',id]);
    const token=await manageWorkItemOperator(pool,['create',id+'-operator','finance','read,open,accept,collect-evidence,follow-up,escalate'+(enterprise?',assign':''),id]);
    const seed=await seedGateway(pool,{origin:'https://supplier.invalid',payer,recipient,organizationId:id});
    return {token,merchantId:seed.merchantId,taskId:seed.taskId};
  }
  const [a,b]=await Promise.all([org('soak-a'),org('soak-b')]);
  const base='/finance/operations/supplier-billing',merchant=base+'/merchants/'+a.merchantId;
  async function call(path,token,body,expected=200){
    const t=performance.now();const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
    const data=await r.json();times.push(performance.now()-t);requests++;
    assert.ok([expected].flat().includes(r.status),'Unexpected HTTP '+r.status+' for '+path+' '+(data.code ?? ''));return data;
  }
  const purchase=randomUUID(),nonce='0x'+randomBytes(32).toString('hex');
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,merchant_id,task_id,budget_day,budget_status,authorized_at)
    VALUES($1,'https://supplier.invalid/trace',$2,$3,$4,1000,$5,$6,'2025-04-03','spent','2025-04-03 09:00Z')`,[purchase,nonce,payer,recipient,a.merchantId,a.taskId]);
  await pool.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,1000,$4)',[purchase,randomUUID(),nonce,'2025-04-16T00:00:00Z']);
  const clause=metered?'Charge one thousand atomic units for every measured input token.':'Each evidenced execution is billable.';
  await call(merchant+'/terms',a.token,{version:'april',basis:metered?'metered-usage':'execution',unitPrice:'1000',effectiveFrom:'2025-04-01T00:00:00Z',clause,
    ...(metered?{meter:{unit:'input-token',perQuantity:'1',rounding:'down-per-request'}}:{}),...(handoff?{source:{reference:'signed-in-fixture',text:clause}}:{})},201);
  const invoice={reference:'april',version:'april',start:'2025-04-01T00:00:00Z',end:'2025-05-01T00:00:00Z',
    lines:[{lineId:'one',requestId:purchase,units:1,amount:'1000'},{lineId:'two',requestId:purchase,units:1,amount:'1000'}]};
  const statement=await call(merchant+'/statements',a.token,invoice,201),detail=base+'/statements/'+statement.id;
  let feeId,serviceToken,expiry=Date.now()+45000,renewals=0;
  const triage='/finance/operations/triage',serviceId='soak-meter-reader';
  if(enterprise){
    serviceToken=await manageWorkItemOperator(pool,['create-service',serviceId,'soak-a','read',new Date(expiry).toISOString()]);
    const line=detail+'/reviews/'+statement.review.id+'/items/'+purchase;
    const caseResult=await call(line+'/decisions',a.token,{action:'escalate',reason:'Synthetic ambiguous retry needs an evidence roster.'},201);feeId=caseResult.caseId;
    await call(triage+'/supplier/'+feeId+'/routing',a.token,{expectedVersion:1,assigneeId:'soak-a-operator',priority:'high',
      dueAt:new Date(Date.now()+seconds*1000).toISOString(),note:'Track the synthetic metering evidence through this exercise.'},201);
  }
  if(metered){
    const authority=await captureIdentityCheckpoint(pool);pin=evidenceDigest(authority);
    await app.close();
    // Observe the planned outage before testing the newly guarded listener on the same port.
    await assert.rejects(fetch(origin+'/health/live',{signal:AbortSignal.timeout(1000)}));
    app=makeApp();await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});
    await call('/health/ready',a.token,undefined,503);await call(detail,a.token,undefined,503);
    await reconcileRestoredIdentities(pool,authority,pin,authority.capturedAt,true);
    await call('/health/ready',a.token);
  }
  const outcomes={},started=performance.now();let revision=0;
  while(performance.now()-started<seconds*1000 && !controller.signal.aborted){
    const checkpoint=times.length;let error=null;
    try{
      const [read,other,list,replay]=await Promise.all([call(detail,a.token),call(detail,b.token,undefined,404),call(base+'/statements',b.token),call(merchant+'/statements',a.token,invoice)]);
      assert.equal(other.code,'STATEMENT_NOT_FOUND');assert.equal(list.items.length,0);assert.equal(replay.id,statement.id);
      assert.equal(read.review.report.totals.netPosted,'1000');
      if(rounds%(metered?5:20)===0){
        revision++;
        if(metered){
          const amounts=revision%3===1?['1','0']:['1','1'];
          for(const party of ['buyer','merchant']){
            const measured=party==='merchant'&&revision%3===0?['2','0']:amounts;
            await call(merchant+'/quantity-readings',a.token,{requestId:purchase,party,unit:'input-token',revision,coverage:'complete',
              sourceRef:party+'/meter',observedAt:'2025-04-30T00:00:00Z',entries:measured.map((quantity,i)=>({key:'segment-'+i,quantity}))},201);
          }
        }else await call(merchant+'/service-evidence',a.token,{requestId:purchase,kind:'execution-log',revision,coverage:'complete',
          sourceRef:'meter/snapshot-'+revision,observedAt:'2025-04-30T00:00:00Z',entries:revision%2?['e1']:['e1','e2']},201);
      }
      const refreshed=await call(detail+'/reviews',a.token,{});
      const line=detail+'/reviews/'+refreshed.id+'/items/'+purchase;
      const investigation=await call(line+'/investigations',a.token,{attempt:'hourly',planner:'rules'},[200,201]);
      const expected=metered?['quantity-conflict','review-charge','accept-match'][revision%3]:revision%2?'review-charge':'accept-match';
      assert.equal(investigation.run.result.recommendation.outcome,expected);outcomes[expected]=(outcomes[expected]??0)+1;
      if(metered)assert.equal(refreshed.report.items[0].expected,revision%3===0?null:revision%3===1?'1000':'2000');
      if(enterprise){
        if(Date.now()>=expiry-1000){
          // Avoid deliberately racing a near-expired user request with the database clock.
          await delay(Math.max(0,expiry-Date.now()+80));
          await call('/finance/session',serviceToken,undefined,401);
          const old=serviceToken;expiry=Date.now()+30*60*1000;
          serviceToken=await manageWorkItemOperator(pool,['renew-service',serviceId,new Date(expiry).toISOString()]);
          await call('/finance/session',old,undefined,401);renewals++;
        }
        const [cash,mine,foreign,model]=await Promise.all([call(base+'/spending/activity?from=2025-04-01&until=2025-05-01',serviceToken),
          call(triage+'?queue=mine',a.token),call(triage+'?queue=team',b.token),call(triage+'/model-activity',serviceToken)]);
        assert.equal(cash.items.length,1);assert.equal(cash.items[0].requestId,purchase);
        assert.ok(mine.items.some(r=>r.id===feeId&&r.kind==='supplier'&&r.priority==='high'));
        assert.equal(foreign.items.length,0);assert.equal(model.organizationId,'soak-a');assert.equal(model.totals.started,0);
      }
      if(handoff){
        const record=await call(line+'/handoffs',a.token,{attempt:'capture-'+refreshed.id,advisoryId:investigation.run.id},[200,201]);
        const receipt=record.receipt,retained=firstPacket??{id:receipt.id,pin:record.receiptSha256};firstPacket=retained;
        const [pack,current,otherCash]=await Promise.all([call(base+'/handoffs/'+retained.id,a.token),call(base+'/handoffs/'+receipt.id,a.token),
          call(base+'/spending?from=2025-04-01&until=2025-05-01&network=arc',a.token)]);
        await call(base+'/handoffs/'+receipt.id,b.token,undefined,404);
        const historic=await verifySupplierHandoff(pack,retained.pin),latest=await verifySupplierHandoff(current,record.receiptSha256);
        assert.equal(historic.verifiedSourceRecords,metered?2:1);assert.equal(latest.groundedObservations,metered?5:4);assert.equal(otherCash.totals.netPosted,'0');
        if(restarts.length<2 && performance.now()-started>=seconds*1000*(restarts.length+1)/3){
          const at=performance.now();await app.close();
          await assert.rejects(fetch(origin+'/health/live',{signal:AbortSignal.timeout(1000)}));
          app=makeApp();await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});
          const back=await call(base+'/handoffs/'+retained.id,a.token);
          assert.equal((await verifySupplierHandoff(back,retained.pin)).externallyPinned,true);
          restarts.push({round:rounds+1,utc:new Date().toISOString(),restoredMs:Math.round(performance.now()-at),originalReceipt:retained.pin});
        }
      }
    }catch(err){error=String(err.message).slice(0,220);errors.push({round:rounds,error});}
    const memory=process.memoryUsage().rss;rss.push(memory);
    await samples.writeFile(JSON.stringify({round:++rounds,utc:new Date().toISOString(),latencyMs:times.slice(checkpoint).map(t=>Math.round(t*10)/10),rssBytes:memory,serviceRenewals:renewals,serviceRestarts:restarts.length,error})+'\n');await samples.sync();
    if(error)break;
    const left=seconds*1000-(performance.now()-started);if(left>0)await delay(Math.min(left,interval),undefined,{signal:controller.signal}).catch(()=>{});
  }
  const {rows:[counts]}=await pool.query(`SELECT (SELECT count(*)::int FROM gateway_payment_journal) AS payments,
    (SELECT count(*)::int FROM gateway_refund_requests) AS refunds,(SELECT count(*)::int FROM supplier_statements) AS statements,
    (SELECT count(*)::int FROM operator_access_denials WHERE organization_id='soak-b') AS denials,
    (SELECT count(*)::int FROM supplier_statement_reviews) AS reviews`);
  const sorted=times.slice().sort((a,b)=>a-b),q=n=>Math.round((sorted[Math.ceil(sorted.length*n)-1] ?? 0)*100)/100;
  const successful=errors.length===0&&!controller.signal.aborted&&rounds>0&&counts.payments===1&&counts.refunds===0&&counts.statements===1&&counts.denials===rounds*(handoff?2:1)&&(!handoff||restarts.length===2);
  const report={passed:successful,profile:values.profile,serviceRenewals:renewals,restarts,firstPacket,cutoverPin:pin??null,outcomes,scope:'Synthetic, parallel HTTP calls with real PostgreSQL. No external network, model, signer or operator.',
    finished:new Date().toISOString(),durationSeconds:(performance.now()-started)/1000,rounds,requests,errors,counts,httpMs:{p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)},
    processRssBytes:{start:rss[0],end:rss.at(-1),max:Math.max(...rss)}};
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));if(!successful)process.exitCode=1;
}finally{await samples.close();await app.close();await db.close();process.off('SIGTERM',interrupt);process.off('SIGINT',interrupt);}
