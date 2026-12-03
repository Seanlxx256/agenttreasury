import assert from 'node:assert/strict';
import {open,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {verifySupplierHandoff} from '../dist/src/verify-supplier-handoff.js';

export async function observeRevisions({seconds,interval,dir,api,base,vendor,north,south,initial,original,lines,request,receipt,initialCase}){
  const startedAt=new Date().toISOString(),start=performance.now(),deadline=start+seconds*1000;
  const log=await open(join(dir,'revision-samples.jsonl'),'wx');
  let effective=initial,activeCase=initialCase,rounds=0,mutations=0,receipts=0,expectedLines=99;
  const snapshot=()=>({startedAt,at:new Date().toISOString(),runtime:process.version,secondsRequested:seconds,
    secondsObserved:Math.round((performance.now()-start)/1000),rounds,mutations,receipts,activeRevision:effective.revision,expectedLines});
  try{
    while(performance.now()<deadline){
      const before=performance.now();
      if(rounds%4===0){
        expectedLines=expectedLines===99?98:99;
        const body={...original,lines:lines.slice(0,expectedLines),supersedesId:effective.id,
          correctionReason:'Synthetic merchant amendment at endurance round '+rounds};
        const prior=effective.id;
        const pair=await Promise.all([api(vendor+'/statements',north,body,[200,201]),api(vendor+'/statements',north,body,[200,201])]);
        assert.deepEqual(pair.map(v=>v.status).sort(),[200,201]);assert.equal(pair[0].data.id,pair[1].data.id);
        effective=pair[0].data;
        const retired=(await api(base+'/cases/'+activeCase,north)).data;
        assert.equal(retired.status,'resolved');activeCase=retired.replacementCaseId;
        const currentCase=(await api(base+'/cases/'+activeCase,north)).data;
        assert.equal(currentCase.previousCaseId,retired.id);assert.equal(currentCase.status,'open');
        const path=base+'/statements/'+effective.id+'/reviews/'+effective.review.id+'/items/'+request;
        const {run}=(await api(path+'/investigations',north,{planner:'rules',attempt:'endurance'},201)).data;
        assert.equal(run.result.amountDecision,'withheld');assert.equal(run.result.recommendation.outcome,'review-supported-records');
        const issue=(await api(path+'/handoffs',north,{attempt:'endurance-revision-'+effective.revision,advisoryId:run.id},201)).data;
        const packet=(await api(base+'/handoffs/'+issue.receipt.id,north)).data;
        assert.equal(packet.content.statement.history.supersedesId,prior);
        assert.equal(packet.content.statement.history.ancestors.length,effective.revision-1);
        assert.equal((await verifySupplierHandoff(packet,issue.receiptSha256)).verifiedSourceRecords,2);
        mutations++;receipts++;
      }
      const [other,spend,list,old]=await Promise.all([
        api(base+'/statements/'+effective.id,south,undefined,404),api(base+'/spending?from=2025-04-01&until=2025-05-01',north),
        api(base+'/statements',north),api(base+'/handoffs/'+receipt.receipt.id,north)
      ]);
      assert.equal(other.data.code,'STATEMENT_NOT_FOUND');
      assert.deepEqual(list.data.items.map(i=>i.id),[effective.id]);
      assert.deepEqual(spend.data.bills.map(b=>[b.id,b.billed]),[[effective.id,String(expectedLines*1000)]]);
      assert.equal(spend.data.totals.posted,'99000');
      assert.equal((await verifySupplierHandoff(old.data,receipt.receiptSha256)).verified,true);
      rounds++;
      await log.writeFile(JSON.stringify({...snapshot(),elapsedMs:Math.round(performance.now()-before)})+'\n');await log.sync();
      await delay(Math.max(0,Math.min(interval-(performance.now()-before),deadline-performance.now())));
    }
    const result={...snapshot(),passed:true,scope:'Repeated synthetic correction lineage with two organizations and an unchanged payment journal'};
    await writeFile(join(dir,'revision-endurance.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});return result;
  }finally{await log.close();}
}
