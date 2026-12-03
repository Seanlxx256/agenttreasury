import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifySupplierHandoff} from '../dist/src/verify-supplier-handoff.js';
import {approveAttachmentInConsole} from './pilot-invoice-browser.mjs';

export async function investigateAttachment({api,base,vendor,north,south,ops,request,statement,revision,save,browser,model}){
  const source='/terms/april/clauses/p4/attachment',path=base+'/statements/'+statement;
  const item=id=>path+'/reviews/'+id+'/items/'+request;
  const inspect=async(id,planner,attempt)=>(await api(item(id)+'/investigations',north,{planner,attempt},201)).data.run;
  const missing=await inspect(revision,'rules','annex-missing');
  assert.equal(missing.result.recommendation.question,'clarify-contract');
  assert.ok(missing.result.recommendation.draft.includes('Annex R'));
  const missingRef=missing.result.observations.find(o=>o.ref.endsWith('/contract-attachment/p4'));
  assert.equal(missingRef.data.status,'not-in-review');assert.ok(missing.result.recommendation.citations.includes(missingRef.ref));
  const first=(await api(item(revision)+'/handoffs',north,{attempt:'unavailable-annex',advisoryId:missing.id},201)).data;
  const initial=(await api(base+'/handoffs/'+first.receipt.id,north)).data;await save('before-attachment.json',initial);
  const quote='Use the final price and currency recorded on the completed carrier resource for this transcript.';
  const text='Annex R, executed copy for this synthetic trial.\n'+quote;
  const input={reference:'Annex R',quote,text},hash=createHash('sha256').update(text).digest('hex');
  await api(vendor+source,ops,input,403);await api(vendor+source,south,input,404);
  await api(vendor+source,north,{...input,reference:'Annex J'},422);
  await api(vendor+source,north,{...input,sha256:'0'.repeat(64)},422);
  await api(vendor+source,north,{...input,quote:'Use any listed price.'},422);
  if(browser){
    await approveAttachmentInConsole(browser,input);
    assert.equal((await api(vendor+source,north,input)).data.sha256,hash);
  }else{
    const replies=await Promise.all([api(vendor+source,north,input,[200,201]),api(vendor+source,north,input,[200,201])]);
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,201]);
  }
  await api(vendor+source,north,{...input,text:text+'\nAdditional line.'},409);
  const unchanged=(await api(base+'/handoffs/'+first.receipt.id,north)).data;
  assert.deepEqual(unchanged,initial);assert.equal((await verifySupplierHandoff(unchanged,first.receiptSha256)).verified,true);
  const next=(await api(path+'/reviews',ops,{},200)).data.id;assert.notEqual(next,revision);
  const assisted=await inspect(next,'rules','annex-available');
  assert.equal(assisted.result.recommendation.question,'provider-price');assert.equal(assisted.result.amountDecision,'withheld');
  const evidence=assisted.result.observations.find(o=>o.ref.endsWith('/contract-attachment/p4'));
  assert.equal(evidence.data.sha256,hash);assert.ok(assisted.result.recommendation.citations.includes(evidence.ref));
  const after=(await api(item(next)+'/handoffs',north,{attempt:'approved-annex',advisoryId:assisted.id},201)).data;
  const packet=(await api(base+'/handoffs/'+after.receipt.id,north)).data;
  assert.equal((await verifySupplierHandoff(packet,after.receiptSha256)).verified,true);
  assert.equal(packet.content.terms.attachments.p4.document.text,text);await save('after-attachment.json',packet);
  let modelResult=null;
  if(model){const run=await inspect(next,'model','annex-actual-model');await save('model-attachment.json',run);
    const signed=(await api(item(next)+'/handoffs',north,{attempt:'annex-model-choice',advisoryId:run.id},201)).data;
    const modelPacket=(await api(base+'/handoffs/'+signed.receipt.id,north)).data;
    assert.equal((await verifySupplierHandoff(modelPacket,signed.receiptSha256)).verified,true);
    await save('model-attachment-handoff.json',modelPacket);
    modelResult={status:run.status,outcome:run.result.recommendation?.outcome??null,question:run.result.recommendation?.question??null,
      competingSources:run.result.recommendation?.competingSources??null,amountDecision:run.result.amountDecision};}
  const result={fixture:'one finance-declared governing attachment',humanParticipants:0,missing:missing.result.recommendation.question,
    supplied:assisted.result.recommendation.question,sha256:hash,priorReceiptVerified:true,afterReceiptVerified:true,
    financeIdentity:packet.content.terms.attachments.p4.approvedBy,browser:!!browser,model:modelResult};
  await save('attachment-result.json',result);return result;
}
