// Map sanitized, archived Arc evidence into an isolated buyer workflow. All contract and invoice claims are synthetic.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {buildApp} from '../dist/src/app.js';
import {seedGateway} from '../dist/src/seed.js';
import {manageWorkItemOperator} from '../dist/src/work-item-operator-cli.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {verifyModernSigningAcceptance} from '../dist/src/verify-gateway-signing-acceptance.js';

const {values}=parseArgs({options:{archive:{type:'string',default:'docs/evidence/stage-6-modern-signing.json'},output:{type:'string'}}});
if(!values.output)throw new Error('Supply --output NEW_DIRECTORY');
const archive=JSON.parse(await readFile(values.archive,'utf8')),verified=verifyModernSigningAcceptance(archive);
const s=archive.signing,j=archive.batch.journal,dt=new Date(archive.capturedAt),day=dt.toISOString().slice(0,10);
const start=day+'T00:00:00.000Z',end=new Date(Date.parse(start)+86400000).toISOString(),requestId=s.requestId;
await mkdir(values.output,{recursive:false});
const save=(file,body)=>writeFile(join(values.output,file),JSON.stringify(body,null,2)+'\n',{flag:'wx'});
await save('provenance.json',{archive:{file:values.archive,digest:archive.digest,verified},
  copied:['authorization fields','Gateway observation','payment journal identifiers and amount','delivery presence and purchase commitment assessment from the archived signing report'],
  synthetic:['organization and staff','merchant endpoint','research task','contract terms','two invoice lines','review and escalation decisions'],
  approximated:['The archival capture timestamp is the upper bound used to place journal and observation rows in the isolated replay. Original row posting time is unavailable.'],
  omitted:['bearer signature','private key','actual result payload','seller receipt roster','refund right','per-authorization cryptographic inclusion proof'],
  networkRequestsDuringReplay:0});
const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
let phase='seed',failed=false;
try{
  const org='arc-replay',outsider='arc-other';
  for(const id of [org,outsider])await manageWorkItemOperator(pool,['create-org',id]);
  const staff=await manageWorkItemOperator(pool,['create','arc-replay-analyst','operations','read,open,collect-evidence,follow-up,escalate',org]);
  const finance=await manageWorkItemOperator(pool,['create','arc-replay-finance','finance','read,assign,accept,follow-up,collect-evidence',org]);
  const foreign=await manageWorkItemOperator(pool,['create','arc-other-analyst','operations','read',outsider]);
  const task=await seedGateway(pool,{origin:'https://archive-replay.invalid',network:'arcTestnet',organizationId:org,payer:s.authorization.from,recipient:s.authorization.to},1000,1000);
  await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,amount_units,task_id,budget_day,budget_status,merchant_id,
      authorized_at,delivery,commitment_satisfied,signing_authorization,signing_started_at,submitted_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'spent',$9,$10,$11,$12,$13,$10,$14)`,[requestId,'https://archive-replay.invalid/trace/'+requestId,
    s.authorization.nonce,s.authorization.from,s.authorization.to,s.amountUnits,task.taskId,day,task.merchantId,s.signingStartedAt,
    JSON.stringify({historicalPresence:s.delivery.buyer,sourceDigest:archive.digest}),s.delivery.commitmentSatisfied,JSON.stringify(s.authorization),s.submittedAt]);
  await pool.query('UPDATE research_tasks SET spent=$2 WHERE id=$1',[task.taskId,s.budget.spent]);
  await pool.query('INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,$4,$5)',[requestId,j.transferId,j.batchHash,j.amount,archive.capturedAt]);
  for(const observation of archive.batch.observations)await pool.query('INSERT INTO gateway_payment_observations(request_id,source,evidence,checked_at) VALUES($1,$2,$3,$4)',
    [requestId,'finance',JSON.stringify(observation.evidence),archive.batch.capturedAt]);
  const journals=async()=>({request:requestId,payments:(await pool.query('SELECT amount::text,transfer_id,batch_hash FROM gateway_payment_journal ORDER BY request_id')).rows,
    refundRequests:(await pool.query('SELECT count(*)::int AS n FROM gateway_refund_requests')).rows[0].n,
    signingRows:(await pool.query('SELECT count(*)::int AS n FROM gateway_signatures')).rows[0].n,
    budget:(await pool.query('SELECT spent::text,reserved::text FROM research_tasks WHERE id=$1',[task.taskId])).rows[0]});
  const before=await journals(),activity=[];
  const api=async(token,path,body,expected=200)=>{
    const res=await app.inject({url:path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
    const data=res.json();activity.push({path,status:res.statusCode,responseDigest:evidenceDigest(data)});
    assert.equal(res.statusCode,expected,data.code??res.statusMessage);return data;
  };
  phase='reconcile invoice';
  const base='/finance/operations/supplier-billing',vendor=base+'/merchants/'+task.merchantId;
  await api(finance,vendor+'/terms',{version:'replay-delivery',basis:'successful-delivery',unitPrice:'1000',effectiveFrom:start,clause:'Synthetic exercise: bill one unit for each distinct successful delivery.'},201);
  const bill=await api(staff,vendor+'/statements',{reference:'replay-buyer-question',version:'replay-delivery',start,end,
    lines:['reported-first','reported-retry'].map(lineId=>({lineId,requestId,amount:'1000',units:1}))},201);
  const row=bill.review.report.items[0],line=base+'/statements/'+bill.id+'/reviews/'+bill.review.id+'/items/'+requestId;
  assert.equal(row.verifiedMinimum,'1000');assert.equal(row.expected,null);assert.equal(row.purchase.transferId,j.transferId);
  const investigation=await api(staff,line+'/investigations',{planner:'rules',attempt:'archived-check'},201);
  assert.equal(investigation.run.result.recommendation.outcome,'ask-delivery');
  const handoff=await api(staff,line+'/decisions',{action:'escalate',reason:'The archive records payment and buyer receipt; a complete roster is needed to review both reported charges.'},201);
  const feeCase=await api(finance,base+'/cases/'+handoff.caseId);
  await api(foreign,base+'/cases/'+handoff.caseId,undefined,404);
  await save('evidence-and-draft.json',{item:row,investigation:investigation.run,staffHistory:feeCase.events});
  phase='verify audit boundaries';
  const after=await journals();assert.deepEqual(before,after);assert.equal(after.signingRows,0);assert.equal(after.refundRequests,0);
  await save('report.json',{status:'passed',archiveCapturedAt:archive.capturedAt,scope:'Archived testnet payment, fictional two-line invoice, isolated buyer finance review; zero operators recruited.',
    recordedPaymentUnits:j.amount,claimedInvoiceUnits:row.billed,verifiedContractMinimum:row.verifiedMinimum,verifiedContractTotal:row.expected,
    outcome:investigation.run.result.recommendation.outcome,caseId:feeCase.id,checks:{distinctSourceTypes:true,originalTransferReferenced:true,
      unsupportedFeeWithheld:true,otherOrganizationDenied:true,ledgerAndBudgetUnchanged:true,newSignatures:0,newPayments:0},before,after,activity});
}catch(e){failed=true;await save('failure.json',{phase,message:e.message});console.error(phase+': '+e.message);}
finally{await app.close();await db.close();}
if(failed)process.exitCode=1;else console.log('Archived testnet purchase, synthetic bill and finance handoff verified.');
