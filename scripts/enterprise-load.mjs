import assert from 'node:assert/strict';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';

// Called only by enterprise-acceptance on its owned loopback server and synthetic organization pair.
export async function exerciseEnterpriseLoad({origin,north,south,base,detail,vendor,invoice,pool,seconds,onTier}) {
  if(new URL(origin).hostname!=='127.0.0.1'||!Number.isInteger(seconds)||seconds<1||seconds>90)throw new Error('Expected isolated loopback and 1..90 seconds per tier.');
  const date='?from=2025-01-01&until=2025-02-01';
  const workloads=[
    {key:'team-spend',path:base+'/spending'+date,valid:d=>d.totals.netPosted==='99000'},
    {key:'posted-services',path:base+'/spending/activity'+date,valid:d=>d.items.length===25&&!!d.nextCursor},
    {key:'review',path:detail,valid:d=>d.review.report.totals.billed==='101000'},
    {key:'other-tenant',path:detail,other:true,status:404,valid:d=>d.code==='STATEMENT_NOT_FOUND'},
    {key:'identical-import',path:vendor+'/statements',body:invoice,valid:d=>d.created===false&&!!d.id},
    {key:'finance-cases',path:base+'/cases',valid:d=>d.items.length===1}
  ];
  const quantile=(data,p)=>Math.round((data[Math.max(0,Math.ceil(p*data.length)-1)]??0)*10)/10;
  const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return {count:sorted.length,p50:quantile(sorted,.5),p95:quantile(sorted,.95),p99:quantile(sorted,.99),max:quantile(sorted,1)};};
  const results=[];
  for(const concurrency of [1,6,16]){
    let cursor=0,unexpected=0,bytes=0;
    const byPath=new Map(workloads.map(w=>[w.key,[]])),statusCounts={},failures=[];
    const timer=monitorEventLoopDelay({resolution:20});timer.enable();
    const start=performance.now(),until=start+seconds*1000,startRss=process.memoryUsage().rss;
    async function run(){
      while(performance.now()<until){
        const w=workloads[cursor++%workloads.length],t=performance.now();
        try{
          const res=await fetch(origin+w.path,{method:w.body?'POST':'GET',headers:{authorization:'Bearer '+(w.other?south:north),'content-type':'application/json'},
            body:w.body?JSON.stringify(w.body):undefined,signal:AbortSignal.timeout(12000)});
          statusCounts[res.status]=(statusCounts[res.status]??0)+1;
          const text=await res.text();bytes+=Buffer.byteLength(text);
          if(res.status!==(w.status??200)||!w.valid(JSON.parse(text)))throw new Error('unexpected status or business invariant: '+res.status);
        }catch(error){unexpected++;if(failures.length<20)failures.push({workload:w.key,message:error.message.slice(0,180)});}
        byPath.get(w.key).push(performance.now()-t);
        await delay(50);
      }
    }
    await Promise.all(Array.from({length:concurrency},run));timer.disable();
    const elapsed=performance.now()-start,byOperation=Object.fromEntries([...byPath].map(([k,v])=>[k,stats(v)]));
    const result={concurrency,seconds:elapsed/1000,requests:cursor,rps:Math.round(10000*cursor/elapsed)/10,unexpected,statusCounts,byOperation,
      combined:stats([...byPath.values()].flat()),returnedBytes:bytes,eventLoopP99Ms:Math.round(timer.percentile(99)/100000)/10,
      rssBytes:{start:startRss,end:process.memoryUsage().rss},failures};
    results.push(result);await onTier(result);
  }
  const {rows:[ledger]}=await pool.query(`SELECT (SELECT count(*)::int FROM gateway_payment_journal) AS posted,
    (SELECT count(*)::int FROM gateway_refund_requests) AS refund_requests,(SELECT count(*)::int FROM supplier_statements) AS statements`);
  assert.deepEqual(ledger,{posted:100,refund_requests:0,statements:1});
  assert.ok(results.every(r=>r.unexpected===0),'Unexpected HTTP result or accounting/tenant invariant under concurrent load');
  return {scope:'Closed-loop synthetic two-tenant local HTTP load, 50 ms think time, zero external providers or model requests. Expected foreign denials count as successful checks.',
    secondsPerTier:seconds,results,ledger};
}
