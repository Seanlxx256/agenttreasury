'use strict';
const billingPath='/operations/supplier-billing';
let billingPage=null,billingListVersion=0,billingSelection=0;

function displayUSDC(value) {
  const n=BigInt(value),m=n<0n?-n:n;
  return (n<0n?'-':'')+(m/1000000n)+'.'+String(m%1000000n).padStart(6,'0')+' USDC';
}
const billingPost=(path,body)=>financeApi(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function billingButton(title,action) {
  const button=element('button',title);button.type='button';
  button.addEventListener('click',()=>showErrors(async()=>{
    button.disabled=true;try{await action();}finally{button.disabled=false;}
  }));
  return button;
}
function billingIntake() {
  const root=byId('supplier-intake');root.replaceChildren();
  const types={};
  if(canWorkItem('open')) types.statements='Usage statement';
  if(canWorkItem('collect-evidence')){types['service-evidence']='Service evidence';types['quantity-readings']='Buyer or supplier quantity meter';}
  if(role==='finance' && canWorkItem('accept')) types.terms='Billing terms';
  if(!Object.keys(types).length)return;
  const entry=element('details'),form=element('form'),merchant=element('input'),file=element('input');
  const type=workItemSelect('Document type',types);
  merchant.placeholder='Merchant ID';merchant.required=true;merchant.setAttribute('aria-label','Merchant ID');
  file.type='file';file.accept='application/json,.json';file.required=true;file.setAttribute('aria-label','Billing document JSON file');
  const submit=element('button','Import document');submit.type='submit';
  form.append(merchant,type,file,submit);entry.append(element('summary','Import billing documents'),form);root.append(entry);
  form.addEventListener('submit',event=>{event.preventDefault();showErrors(async()=>{
    const session=generation,selected=file.files?.[0];if(!selected || selected.size>600000) throw new Error('Choose a JSON file up to 600 KB.');
    if(!/^[0-9a-f-]{36}$/.test(merchant.value.trim()))throw new Error('Enter the merchant UUID.');
    const path=billingPath+'/merchants/'+merchant.value.trim()+'/'+type.value;
    const value=JSON.parse(await selected.text());if(session!==generation)return;
    const result=await billingPost(path,value);if(session!==generation)return;
    notice.textContent=result.created?'Document recorded.':'Identical document already recorded.';
    await billingList(false);
  });});
}
async function billingList(more=false) {
  const session=generation,load=++billingListVersion;
  const data=await financeApi(billingPath+'/statements'+(more&&billingPage?'?before='+encodeURIComponent(billingPage):''));
  if(session!==generation || load!==billingListVersion)return;
  const list=byId('supplier-statements');
  if(!more){list.replaceChildren();billingIntake();}
  for(const s of data.items) {
    const row=element('li');row.append(billingButton(s.reference+(s.revision>1?' · revision '+s.revision:'')+' · '+displayUSDC(s.totals.billed)+' · '+s.totals.exceptions+' exceptions',()=>billingDetail(s.id)));list.append(row);
  }
  if(!more && !data.items.length)list.append(element('li','No statements in this organization.'));
  billingPage=data.nextBefore;byId('supplier-more').hidden=!billingPage;
}
function labeledSource(title,value) {
  const panel=element('details');panel.append(element('summary',title),element('pre',JSON.stringify(value,null,2)));return panel;
}
async function billingDetail(id,selectedRequest,selectedReview) {
  const session=generation,seq=++billingSelection,current=()=>session===generation && seq===billingSelection;
  const path=billingPath+'/statements/'+id,data=await financeApi(path+(selectedReview?'?reviewId='+encodeURIComponent(selectedReview):''));
  if(!current())return;
  const {review,statement,decisions}=data,{report}=review,root=byId('supplier-detail');
  root.replaceChildren(element('h3',statement.reference),metadata([
    ['Billing period',String(statement.start).slice(0,10)+' to '+String(statement.end).slice(0,10)+' (exclusive)'],
    ['Vendor billed',displayUSDC(report.totals.billed)],['Gateway journal',displayUSDC(report.totals.grossPosted)],
    ['Recorded refunds',displayUSDC(report.totals.refundsPosted)],['Net paid',displayUSDC(report.totals.netPosted)],
    ['Contract amount with sufficient evidence',displayUSDC(report.totals.knownContractualAmount)],
    ['Groups without a verified total',report.totals.unknownExpected],['Evidence revision',review.id]]),
    labeledSource('Versioned billing terms',report.terms),labeledSource('Evidence capture chronology',data.captures));
  if(statement.supersedesId)root.append(element('p','Revision '+statement.revision+'. '+statement.correctionReason),
    billingButton('View previous statement',()=>billingDetail(statement.supersedesId)));
  if(data.replacedById)root.append(billingButton('View replacement statement',()=>billingDetail(data.replacedById)));
  if(!data.replacedById && role==='finance' && canWorkItem('accept') && canWorkItem('open')){
    const panel=element('details'),form=element('form'),file=formInput('Corrected statement JSON file','file');
    file.input.accept='application/json,.json';file.input.required=true;
    const reason=formInput('Reason for the supplier correction','text');reason.input.required=true;reason.input.maxLength=1000;
    form.append(file.wrapper,reason.wrapper,element('button','Record corrected statement'));
    panel.append(element('summary','Record a supplier correction'),form);root.append(panel);
    onSubmit(form,async()=>{
      const selected=file.input.files?.[0];
      if(!selected || selected.size>600000)throw new Error('Choose a corrected statement up to 600 KB.');
      const replacement=JSON.parse(await selected.text());if(!current())return;
      if(replacement.reference!==statement.reference)throw new Error('Select a correction for this statement reference.');
      const result=await billingPost(billingPath+'/merchants/'+statement.merchantId+'/statements',
        {...replacement,supersedesId:id,correctionReason:reason.input.value.trim()});
      if(current()){await billingList(false);if(current())await billingDetail(result.id);}
    });
  }
  const original=element('div');
  root.append(billingButton('Open original billing agreement',async()=>{
    const v=await financeApi(billingPath+'/merchants/'+statement.merchantId+'/terms/'+encodeURIComponent(report.terms.version)+'/source');
    if(!current())return;
    original.replaceChildren(metadata([['Source',v.sourceKind],['Approved by',v.approvedBy??'Shared finance credential'],['Recorded at',timestamp(v.approvedAt)]]));
    if(v.document){
      const panel=await agreementSourcePanel(v.document,report.terms);
      if(current())original.append(panel);
    }
  }),original);
  const latestReview=data.captures?.[0]?.reviewId,currentEvidence=!data.replacedById && (!latestReview||latestReview===review.id);
  for(const clause of report.terms.qualifications??[]){
    if(!clause.requiredAttachment)continue;
    const panel=element('details'),approved=Object.hasOwn(report.terms.attachments??{},clause.id)?report.terms.attachments[clause.id]:null;
    panel.append(element('summary',clause.requiredAttachment+' · '+(approved?'Approved attachment':'Attachment pending')));
    if(approved){
      panel.append(metadata([['Approved by',approved.approvedBy],['Approved at',timestamp(approved.approvedAt)]]),
        await agreementSourcePanel(approved.document,{clause:approved.quote,qualifications:[]}));
      if(!current())return;
    }else if(currentEvidence&&operatorId&&role==='finance'&&canWorkItem('accept')){
      const form=element('form'),file=formInput('Original attachment text file','file'),quote=element('textarea');
      file.input.accept='text/plain,.txt';quote.setAttribute('aria-label','Operative attachment quote');quote.required=true;quote.maxLength=500;
      form.append(file.wrapper,quote,element('button','Approve contract attachment'));panel.append(form);
      onSubmit(form,async()=>{
        const chosen=file.input.files?.[0];if(!chosen||chosen.size>8192)throw new Error('Choose a UTF-8 text file up to 8 KB.');
        const raw=await chosen.arrayBuffer(),text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
        const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(b=>b.toString(16).padStart(2,'0')).join('');
        if(!current())return;
        await billingPost(billingPath+'/merchants/'+statement.merchantId+'/terms/'+encodeURIComponent(report.terms.version)+'/clauses/'+encodeURIComponent(clause.id)+'/attachment',
          {reference:clause.requiredAttachment,text,quote:quote.value,sha256:digest});
        if(!current())return;
        if(canWorkItem('collect-evidence')){await billingPost(path+'/reviews',{});if(current())await billingDetail(id,selectedRequest);}
        else notice.textContent='Attachment approved. An evidence collector can refresh this review.';
      });
    }else panel.append(element('p','This capture has no approved copy of the referenced attachment.'));
    root.append(panel);
  }
  const history=element('details');history.append(element('summary','Open an earlier capture'));
  for(const c of data.captures??[])history.append(billingButton('Review '+c.reviewId+' · '+timestamp(c.capturedAt),()=>billingDetail(id,selectedRequest,c.reviewId)));
  root.append(history);
  if(!currentEvidence&&!data.replacedById)root.append(element('p','Viewing a historical evidence snapshot.'),billingButton('Return to current evidence',()=>billingDetail(id,selectedRequest)));
  if(!data.replacedById&&canWorkItem('collect-evidence'))root.append(billingButton('Refresh evidence',async()=>{
    await billingPost(path+'/reviews',{});if(current())await billingDetail(id,selectedRequest);
  }));
  const list=element('ul',undefined,'review-queue'),detail=element('section');
  root.append(list,detail);
  let selectedVersion=0;
  function select(item) {
    const itemVersion=++selectedVersion,live=()=>current() && itemVersion===selectedVersion;
    const line=path+'/reviews/'+review.id+'/items/'+item.requestId;
    detail.replaceChildren(element('h4',item.requestId),metadata([['Finding',item.status],['Billed',displayUSDC(item.billed)],
      ['Verified contract amount',item.expected===null?'Unknown':displayUSDC(item.expected)],['Net posted',displayUSDC(item.netPosted)]]),
      labeledSource('Payment and line-rate checks',{paymentEvidence:item.paymentEvidence,rateExceptions:item.rateExceptions}),
      labeledSource('Original usage lines',item.invoice),labeledSource('Purchase, delivery, verified payment and refund',item.purchase),
      labeledSource('Staff decisions',decisions.filter(d=>d.requestId===item.requestId)));
    if(item.measurement)detail.append(labeledSource('Buyer and supplier meter comparison',item.measurement));
    if(item.purchase){
      detail.append(purchaseTrailPanel(item.requestId,live));
      const repliesPath=path+'/items/'+item.requestId+'/party-replies',proof=element('div');
      async function viewReplies(before){
        const data=await financeApi(repliesPath+(before?'?before='+before:''));
        if(!live())return;
        proof.replaceChildren(labeledSource('Original party responses',data.items));
        if(data.nextBefore)proof.append(billingButton('Earlier party responses',()=>viewReplies(data.nextBefore)));
      }
      detail.append(billingButton('View original party responses',()=>viewReplies()),proof);
      if(currentEvidence&&report.terms.qualifications?.length&&canWorkItem('collect-evidence')){
        const intake=element('details'),form=element('form'),kind=workItemSelect('Reply document type',{'retry-timeline':'Retry timeline','credit-memo':'Credit memo','dedup-retention':'Operation key history','plan-configuration':'Effective plan and configuration','provider-price':'Provider price and currency'});
        const file=formInput('Party response JSON file','file');file.input.accept='application/json,.json';
        form.append(kind,file.wrapper,element('button','Record response and refresh evidence'));
        intake.append(element('summary','Record a response to the inquiry'),form);detail.append(intake);
        onSubmit(form,async()=>{
          const f=file.input.files?.[0];if(!f||f.size>50000)throw new Error('Choose a JSON response up to 50 KB.');
          const document=JSON.parse(await f.text());if(!live())return;
          await billingPost(repliesPath+'/'+kind.value,document);if(!live())return;
          await billingPost(path+'/reviews',{});if(live())await billingDetail(id,item.requestId);
        });
      }
    }
    const output=element('div'),actions=element('div',undefined,'form-actions');
    let viewedRun=null;
    function show(run) {
      viewedRun=run.status==='running'?null:run.id;
      const trace=run.result;
      output.replaceChildren(element('h4',run.planner+' investigation · '+run.status),element('p',trace?.recommendation?.draft ?? trace?.stop ?? 'In progress.'),
        ...(trace?.requestedPlanner==='model' && !trace.modelInvoked?[element('p',trace.investigationProfile==='rules-only'?'The approved agreement specifies a rules-only investigation.':'Standard unit pricing was verified without a model call.')]:[]),
        labeledSource('Cited records and observations',{citations:trace?.recommendation?.citations,observations:trace?.observations}),
        labeledSource('Investigation history',trace?.steps ?? []));
    }
    actions.append(billingButton('View latest investigation',async()=>{
      const history=await financeApi(line+'/investigations');if(live()){
        if(history.items.length)show(history.items[0]);else output.replaceChildren(element('p','No investigations recorded.'));
      }
    }));
    if(canWorkItem('open')){
      for(const planner of ['rules','model']){
        const attempt=crypto.randomUUID();
        actions.append(billingButton(planner==='rules'?'Investigate with rules':'Investigate with Agent',async()=>{
          const {run}=await billingPost(line+'/investigations',{planner,attempt});if(live())show(run);
        }));
      }
    }
    detail.append(actions,output);
    const handoff=element('details'),files=element('div');handoff.append(element('summary','Internal evidence handoff'));
    async function download(id){
      const packet=await financeApi(billingPath+'/handoffs/'+id);if(!live())return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(packet,null,2)+'\n'],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='supplier-handoff-'+id+'.json';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    async function viewFiles(before){
      const result=await financeApi(line+'/handoffs'+(before?'?before='+before:''));if(!live())return;
      files.replaceChildren();
      for(const entry of result.items)files.append(billingButton('Download handoff '+entry.id,()=>download(entry.id)),metadata([['Created by',entry.operatorId],['Evidence SHA-256',entry.evidenceSha256]]));
      if(!result.items.length)files.append(element('p','No handoffs for this evidence revision.'));
      if(result.nextBefore)files.append(billingButton('Older handoffs',()=>viewFiles(result.nextBefore)));
    }
    handoff.append(billingButton('View saved handoffs',()=>viewFiles()));
    if(operatorId&&canWorkItem('follow-up')){
      const receipt=element('div');let key=null,lastAdvisory;
      handoff.append(billingButton('Prepare evidence handoff',async()=>{
        if(!key||lastAdvisory!==viewedRun){key=crypto.randomUUID();lastAdvisory=viewedRun;}
        const issued=await billingPost(line+'/handoffs',{attempt:key,...(viewedRun?{advisoryId:viewedRun}:{})});if(!live())return;
        receipt.replaceChildren(metadata([['Receipt SHA-256',issued.receiptSha256],['Investigation',issued.receipt.advisoryId??'Evidence only']]),
          billingButton('Download verified evidence file',()=>download(issued.receipt.id)));
      }),receipt);
    }
    handoff.append(files);detail.append(handoff);
    if(!currentEvidence)return;
    const decisionsAllowed={};
    if(canWorkItem('follow-up'))decisionsAllowed.inquire='Record supplier inquiry';
    if(canWorkItem('escalate'))decisionsAllowed.escalate='Escalate to finance';
    if(canWorkItem('accept') && role==='finance')decisionsAllowed.accept='Accept reviewed fee';
    if(!Object.keys(decisionsAllowed).length)return;
    const form=element('form'),action=workItemSelect('Finance action',decisionsAllowed),reason=element('textarea');
    reason.required=true;reason.maxLength=1000;reason.placeholder='Reason for this decision';reason.setAttribute('aria-label','Decision reason');
    const submit=element('button','Record decision');submit.type='submit';form.append(action,reason,submit);detail.append(form);
    form.addEventListener('submit',e=>{e.preventDefault();showErrors(async()=>{
      await billingPost(line+'/decisions',{action:action.value,reason:reason.value});if(live())await billingDetail(id,item.requestId);
    });});
  }
  for(const item of report.items) {
    const row=element('li');row.append(billingButton(item.status+' · '+displayUSDC(item.billed)+' · '+item.requestId,()=>select(item)));list.append(row);
  }
  const first=report.items.find(i=>i.requestId===selectedRequest) ?? report.items.find(i=>i.status!=='matched') ?? report.items[0];
  if(first)select(first);
}
byId('supplier-refresh').addEventListener('click',()=>showErrors(()=>billingList(false)));
byId('supplier-more').addEventListener('click',()=>showErrors(()=>billingList(true)));

async function agreementSourcePanel(doc,terms){
  const section=element('section'),raw=new TextEncoder().encode(doc.text);
  section.append(metadata([['Source reference',doc.reference],['SHA-256',doc.sha256]]));
  if(!globalThis.crypto?.subtle){section.append(element('p','Browser checksum verification unavailable.'),element('pre',doc.text));return section;}
  const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(digest!==doc.sha256||raw.length!==doc.bytes){
    section.append(element('p','The displayed source differs from its recorded checksum. Reopen the original evidence before acting.'));return section;
  }
  section.append(element('p','Document checksum verified in this browser.'));
  const options=[{label:'Base charge',span:doc.base,quote:terms.clause},...doc.qualifications.map(q=>({
    label:q.id,span:q,quote:terms.qualifications?.find(r=>r.id===q.id)?.text}))];
  const selector=workItemSelect('Highlight a clause',Object.fromEntries(options.map((v,i)=>[String(i),v.label]))),content=element('pre');
  const decoder=new TextDecoder('utf-8',{fatal:true});selector.value='0';
  function show(){
    const choice=options[Number(selector.value)],span=choice.span;
    if(!Number.isInteger(span.from)||!Number.isInteger(span.to)||span.from<0||span.to>raw.length||span.to<=span.from||
      decoder.decode(raw.slice(span.from,span.to))!==choice.quote){content.textContent='The stored clause range differs from the approved quotation.';return;}
    content.replaceChildren(decoder.decode(raw.slice(0,span.from)),element('mark',choice.quote),decoder.decode(raw.slice(span.to)));
  }
  selector.addEventListener('change',()=>showErrors(show));section.append(selector,content);show();return section;
}
