'use strict';
let spendSelection=0,procurementSelection=0,caseQueueSelection=0;
const procurementPath='/operations/procurement';
function formInput(label,type='text',required=true) {
  const wrapper=element('label',label+' '),input=element('input');input.type=type;input.required=required;wrapper.append(input);
  return {wrapper,input};
}
function onSubmit(form,body) {
  form.addEventListener('submit',event=>{event.preventDefault();showErrors(body);});
}
function unitsFromUsdc(text) {
  if(!/^(0|[1-9]\d{0,21})(?:\.\d{1,6})?$/.test(text))throw new Error('Enter USDC with at most six decimal places.');
  const [whole,fraction='']=text.split('.');return String(BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0')));
}
const spendWindow=byId('spend-window');
onSubmit(spendWindow,async()=>{
  const session=generation,seq=++spendSelection,live=()=>session===generation&&seq===spendSelection;
  const network=spendWindow.elements.namedItem('network').value;
  const from=spendWindow.elements.namedItem('from').value,until=spendWindow.elements.namedItem('until').value;
  const result=await financeApi(billingPath+'/spending?'+new URLSearchParams({from,until,network}));if(!live())return;
  const root=byId('company-spend-detail'),v=result.totals;
  root.replaceChildren(metadata([['Accounting network',result.network==='arcTestnet'?'Arc Testnet':'Arc'],['Payments posted',displayUSDC(v.posted)],['Refunds posted',displayUSDC(v.refunded)],
    ['Net paid',displayUSDC(v.netPosted)],['Purchases authorized',v.orders],['Verified deliveries',v.verifiedDeliveries],
    ['Still reserved on these purchases',displayUSDC(v.stillReserved)],['Open fee groups on overlapping statements',v.unresolvedBillGroups]]));
  if(result.refundNetworkConflicts?.count)root.append(element('p',result.refundNetworkConflicts.count+' refund record(s) name another network and need investigation.'),
    labeledSource('Latest conflicting refund records',result.refundNetworkConflicts.latest));
  const list=element('ul'),activity=element('section');let activitySelection=0;
  async function showActivity(filters={},cursor) {
    const itemSeq=++activitySelection,active=()=>live()&&activitySelection===itemSeq;
    const query=new URLSearchParams({from,until,network,...filters,...(cursor?{cursor}:{})});
    const data=await financeApi(billingPath+'/spending/activity?'+query);if(!active())return;
    activity.replaceChildren(element('h3','Payment and refund postings'));
    if(!data.items.length)activity.append(element('p','No postings in this period.'));
    for(const row of data.items){
      const entry=element('details');entry.append(element('summary',row.service+' · '+displayUSDC(row.amountUnits)+' · '+row.kind+' · '+row.delivery),
        metadata([['Purchase request',row.requestId],['Gateway or refund reference',row.paymentReference],['Posted at (UTC)',row.postedAt],['Current delivery status',row.delivery]]),
        purchaseTrailPanel(row.requestId,active));activity.append(entry);
    }
    if(data.nextCursor)activity.append(billingButton('Next postings',()=>showActivity(filters,data.nextCursor)));
  }
  for(const group of result.groups){
    const entry=element('li'),filters={};
    for(const key of ['agentId','taskId','merchantId'])if(group[key])filters[key]=group[key];
    entry.append(billingButton((group.taskId??'Unassigned task')+' · '+(group.merchantId??'Unassigned supplier')+' · '+displayUSDC(group.netPosted)+' net · '+group.verifiedDeliveries+' verified deliveries',()=>showActivity(filters)));
    list.append(entry);
  }
  root.append(list,billingButton('View all cash postings',()=>showActivity()),activity);
  for(const bill of result.bills)root.append(billingButton(bill.reference+' · '+bill.unresolvedGroups+' open fee groups'+(bill.windowCoverage==='overlap'?' (part of invoice period selected)':''),()=>billingDetail(bill.id)));
  const vendors=[...new Set([...result.groups.map(r=>r.merchantId),...result.bills.map(r=>r.merchantId)].filter(Boolean))];
  if(!vendors.length)return;
  const form=element('form'),vendor=workItemSelect('Supplier to simulate',Object.fromEntries(vendors.map(v=>[v,v])));
  const amount=formInput('Proposed daily gross authorization cap (USDC)'),output=element('div');
  form.append(vendor,amount.wrapper,element('button','Preview daily cap'));root.append(form,output);
  onSubmit(form,async()=>{
    const data=await billingPost(billingPath+'/merchants/'+vendor.value+'/policy-preview',{from,until,network,dailyCap:unitsFromUsdc(amount.input.value.trim())});
    if(live())output.replaceChildren(metadata([['Requests replayed',data.attempted],['Requests blocked',data.blocked],
      ['Authorization amount blocked',displayUSDC(data.blockedAmount)],['Verified deliveries affected',data.impactedVerifiedDeliveries]]),
      labeledSource('Request-level replay',data.rows));
  });
});

async function openSupplierCases(before,append=false) {
  const session=generation,seq=++caseQueueSelection,current=()=>session===generation&&seq===caseQueueSelection;
  const root=byId('supplier-cases'),result=await financeApi(billingPath+'/cases'+(before?'?before='+before:''));
  if(!current())return;if(!append)root.replaceChildren();
  if(!append&&!result.items.length)root.append(element('p','No open supplier fee cases.'));
  for(const row of result.items)root.append(billingButton('Case '+row.id+' · '+row.reference+' · '+(row.overdue?'overdue':'open')+(row.awaitingCorrectionReview?' · withdrawn charge':''),()=>openSupplierCase(row.id)));
  if(result.nextBefore)root.append(billingButton('More fee cases',()=>openSupplierCases(result.nextBefore,true)));
}
async function openSupplierCase(id) {
  const session=generation,seq=++caseQueueSelection,live=()=>session===generation&&seq===caseQueueSelection;
  const path=billingPath+'/cases/'+id,value=await financeApi(path);if(!live())return;
  const root=byId('supplier-cases');
  root.replaceChildren(element('h3','Fee case '+id),metadata([['Supplier statement',value.reference],['Original request',value.requestId],['Status',value.status],
    ['Review due',value.reviewDueAt]]),billingButton('Open statement evidence',()=>billingDetail(value.statementId,value.requestId)),
    labeledSource('Case history',value.events),labeledSource('Linked dispute and refund evidence',value.purchaseTrail));
  if(value.previousCaseId)root.append(billingButton('View originating dispute',()=>openSupplierCase(value.previousCaseId)));
  if(value.replacementCaseId)root.append(billingButton('Continue on the corrected statement',()=>openSupplierCase(value.replacementCaseId)));
  if(value.correction){
    const correction=value.correction;
    root.append(element('p',correction.requestPresent?
      'This request reappeared. Finance must review and accept its current evidence before closing this earlier dispute.':
      'The supplier removed this disputed request. Compare the original evidence with the effective statement before acknowledging the correction.'),
      billingButton('Open effective statement revision '+correction.revision,()=>billingDetail(correction.statementId,correction.requestPresent?value.requestId:undefined)));
  }
  const history=element('section');
  async function sources(kind,before){
    const result=await financeApi(path+'/'+kind+(before?'?before='+before:''));if(!live())return;
    history.replaceChildren(labeledSource(kind==='decisions'?'Original fee decisions':'Case events in this page',result.items));
    if(result.nextBefore)history.append(billingButton('Earlier records',()=>sources(kind,result.nextBefore)));
  }
  root.append(billingButton('Read original fee decisions',()=>sources('decisions')),billingButton('Browse full case history',()=>sources('events')),
    history,caseRoutingPanel('supplier',value,live,()=>openSupplierCase(id)));
  if(value.status==='resolved')return;
  const actions={};if(canWorkItem('follow-up')){actions['follow-up']='Record follow-up';actions['link-work-item']='Link a payment work item';}
  if(role==='finance'&&canWorkItem('accept')){
    if(value.correction&&operatorId)actions['acknowledge-correction']='Acknowledge the current correction';
    else if(!value.awaitingCorrectionReview)actions.resolve='Resolve using accepted review';
  }
  if(!Object.keys(actions).length)return;
  const form=element('form'),action=workItemSelect('Case action',actions),review=formInput('Statement review ID'),work=formInput('Payment work item ID (for links)','text',false),
    note=formInput('Reason');
  function selectReview(){review.input.value=action.value==='acknowledge-correction'?value.correction.reviewId:(value.correction?.originalReviewId??value.events[0]?.reviewId??'');}
  selectReview();action.addEventListener('change',selectReview);
  form.append(action,review.wrapper,work.wrapper,note.wrapper,element('button','Record case action'));root.append(form);
  onSubmit(form,async()=>{
    const body={expectedVersion:value.version,action:action.value,reviewId:review.input.value.trim(),note:note.input.value.trim()};
    if(action.value==='link-work-item')body.workItemId=work.input.value.trim();
    await billingPost(path+'/transitions',body);if(live())await openSupplierCase(id);
  });
}
byId('supplier-cases-refresh').addEventListener('click',()=>showErrors(()=>openSupplierCases()));

async function procurementHome(before,append=false) {
  const session=generation,seq=++procurementSelection,live=()=>session===generation&&seq===procurementSelection;
  const root=byId('procurement-controls'),detail=byId('procurement-detail');
  const data=await financeApi(procurementPath+'/applications'+(before?'?before='+before:''));if(!live())return;
  if(!append){root.replaceChildren();detail.replaceChildren();}
  if(!append&&operatorId&&canWorkItem('open')){
    const form=element('form'),query=formInput('Search Circle’s public service directory'),results=element('div');
    form.append(query.wrapper,element('button','Search directory'));root.append(form,results);
    async function search(offset){
      const page=await billingPost(procurementPath+'/discovery',{query:query.input.value.trim(),offset});if(!live())return;
      results.replaceChildren(element('p','Directory matches: '+page.snapshot.total+'. Page starts at '+page.snapshot.offset+'.'));
      for(const item of page.snapshot.offers){
        const panel=element('details'),offer=item.listing;panel.append(element('summary',offer.provider+' · '+offer.network+' · '+displayUSDC(offer.price)),
          metadata([['Service',offer.resource],['Description',offer.description],['Recipient',offer.payTo],['Gateway',offer.supportsGateway?'Supported':'Unlisted']]));
        const apply=element('form'),delivery=formInput('Required deliverable and conditions'),reason=formInput('Business reason');
        apply.append(delivery.wrapper,reason.wrapper,element('button','Submit for procurement review'));panel.append(apply);results.append(panel);
        onSubmit(apply,async()=>{const r=await billingPost(procurementPath+'/pages/'+page.id+'/applications',{offerHash:item.hash,deliveryTerms:delivery.input.value.trim(),reason:reason.input.value.trim()});
          if(live())await viewProcurement(r.id);});
      }
      if(page.snapshot.nextOffset!==null)results.append(billingButton('Next directory page',()=>search(page.snapshot.nextOffset)));
    }
    onSubmit(form,()=>search(0));
  }
  if(!data.items.length&&!append)root.append(element('p','No supplier applications in this organization.'));
  for(const row of data.items)root.append(billingButton(row.offer.provider+' · '+row.decision+' · '+row.source,()=>viewProcurement(row.id)));
  if(data.nextBefore)root.append(billingButton('More applications',()=>procurementHome(data.nextBefore,true)));
}
async function viewProcurement(id){
  const session=generation,seq=++procurementSelection,live=()=>session===generation&&seq===procurementSelection;
  const path=procurementPath+'/applications/'+id,data=await financeApi(path);if(!live())return;
  const root=byId('procurement-detail');
  root.replaceChildren(element('h3',data.offer.provider),metadata([['Status',data.decision],['Source',data.source],['Requester',data.requester],
    ['Delivery terms',data.deliveryTerms],['Reason',data.reason],['Valid until',data.validUntil??'—']]),labeledSource('Captured offer',data.offer),labeledSource('Decision history',data.history));
  if(!operatorId||role!=='finance'||!canWorkItem('accept'))return;
  if(data.requester!==operatorId&&['pending','approved'].includes(data.decision)){
    const form=element('form'),action=workItemSelect('Procurement decision',data.decision==='pending'?{approved:'Approve',declined:'Decline'}:{revoked:'Revoke'}),
      reason=formInput('Review reason'),until=formInput('Approval expiration (UTC date)','date',false);
    form.append(action,until.wrapper,reason.wrapper,element('button','Record procurement decision'));root.append(form);
    onSubmit(form,async()=>{
      const body={decision:action.value,expectedVersion:data.version??0,reason:reason.input.value.trim()};
      if(action.value==='approved'){if(!until.input.value)throw new Error('Choose an expiration date.');body.validUntil=new Date(until.input.value+'T00:00:00Z').toISOString();}
      await billingPost(path+'/decisions',body);if(live())await viewProcurement(id);
    });
  }
  if(data.decision==='approved'){
    const form=element('form'),task=formInput('Existing compatible Arc testnet task ID');
    form.append(task.wrapper,element('button','Bind approval to task'));root.append(form);
    onSubmit(form,async()=>{const result=await billingPost(path+'/task-bindings',{taskId:task.input.value.trim()});
      if(live())notice.textContent=result.changed?'Approval attached to the existing task.':'This task already uses the approval.';});
  }
}
byId('procurement-start').addEventListener('click',()=>showErrors(()=>procurementHome()));

let distributionRequest=0;
const distributionPath='/operations/distribution-reviews';
async function distributionPage(before) {
  const session=generation,seq=++distributionRequest,live=()=>session===generation&&seq===distributionRequest;
  const page=await financeApi(distributionPath+(before?'?before='+encodeURIComponent(before):''));
  if(!live())return;
  const controls=byId('distribution-controls'),detail=byId('distribution-detail');
  controls.replaceChildren();detail.replaceChildren();
  if(role==='finance'&&canWorkItem('collect-evidence')){
    const form=element('form'),file=formInput('Synthetic holder and transfer file','file');
    file.input.accept='application/json,.json';form.append(file.wrapper,element('button','Import simulation'));controls.append(form);
    onSubmit(form,async()=>{
      const selected=file.input.files?.[0];if(!selected||selected.size>1000000)throw new Error('Choose a simulation JSON file up to 1 MB.');
      const input=JSON.parse(await selected.text());if(!live())return;
      await billingPost(distributionPath,input);if(live())await distributionPage();
    });
  }
  if(!page.items.length)controls.append(element('p','No distribution reviews on this page.'));
  let selected=0;
  for(const r of page.items) controls.append(billingButton(r.reference+' · '+displayUSDC(r.totals.poolUnits),async()=>{
    const selection=++selected,review=await financeApi(distributionPath+'/'+r.id);if(!live()||selection!==selected)return;
    const report=review.report,v=report.totals;
    detail.replaceChildren(element('h3',report.reference),metadata([['Snapshot date',report.recordDate],['Pool allocated',displayUSDC(v.expected)],
      ['Observed transfers',displayUSDC(v.observed)],['Wrong recipient',displayUSDC(v.recipientMismatch)],['Unattributed',displayUSDC(v.unattributed)],
      ['Contradictory transfer records',v.disputedLogKeys],['Holder differences',v.holderExceptions]]),labeledSource('Expected and observed by holder',report.holders),
      labeledSource('Transfer evidence',report.observations),labeledSource('Submitted simulation and checksum',{input:review.input,digest:review.sourceDigest}));
  }));
  if(page.nextBefore)controls.append(billingButton('Next distributions',()=>distributionPage(page.nextBefore)));
}
byId('distribution-start').addEventListener('click',()=>showErrors(()=>distributionPage()));

function caseRoutingPanel(kind,item,live,reload){
  const wrap=element('details');wrap.append(element('summary','Owner, priority and deadline'),
    metadata([['Assigned operator',item.assigneeId??'Unassigned'],['Priority',item.priority??'normal'],['Review due',item.reviewDueAt]]));
  if(!operatorId||!canWorkItem('assign')||['reviewed','resolved'].includes(item.status)||
    (kind==='supplier'||item.owner==='finance')&&role!=='finance'||item.incident==='balance-discrepancy')return wrap;
  const form=element('form'),person=formInput('Assigned operator ID (leave blank for queue)','text',false),
    priority=workItemSelect('Review priority',{urgent:'Urgent',high:'High',normal:'Normal',low:'Low'}),due=formInput('Review deadline (UTC)','datetime-local'),
    reason=formInput('Reason for assignment');
  person.input.value=item.assigneeId??'';priority.value=item.priority;due.input.value=new Date(item.reviewDueAt).toISOString().slice(0,16);
  form.append(person.wrapper,priority,due.wrapper,reason.wrapper,element('button','Save case assignment'));wrap.append(form);
  onSubmit(form,async()=>{
    await billingPost('/operations/triage/'+kind+'/'+item.id+'/routing',{expectedVersion:item.version,assigneeId:person.input.value.trim()||null,
      priority:priority.value,dueAt:new Date(due.input.value+'Z').toISOString(),note:reason.input.value.trim()});
    if(live())await reload();
  });
  return wrap;
}
let triageSelection=0;
async function displayTriage(queue='team',cursor){
  const session=generation,index=++triageSelection,live=()=>session===generation&&index===triageSelection;
  const result=await financeApi('/operations/triage?'+new URLSearchParams({queue,...(cursor?{cursor}:{})}));if(!live())return;
  const toolbar=byId('triage-controls'),root=byId('triage-cases'),choices={team:'Team cases','needs-owner':'Needs an owner'};
  if(operatorId)choices.mine='My cases';
  const picker=workItemSelect('Queue',choices);picker.value=queue;
  picker.addEventListener('change',()=>showErrors(()=>displayTriage(picker.value)));toolbar.replaceChildren(picker,billingButton('Model activity',async()=>{
    const r=await financeApi('/operations/triage/model-activity');if(live())root.replaceChildren(element('h3','Model activity in the past hour'),
      metadata([['Started',r.totals.started],['Finished',r.totals.finished],['Active',r.totals.active],['Expired without completion',r.totals.expiredWithoutFinish],['Capacity denials',r.totals.capacityDenials]]));
  }));root.replaceChildren();
  for(const item of result.items){
    const title=item.priority+' · '+item.subject+' · '+(item.needsOwner?'needs owner':item.assigneeId)+' · '+(item.overdue?'overdue · ':'')+item.dueAt.slice(0,16)+' UTC';
    root.append(billingButton(title,async()=>{
      if(item.kind==='supplier'){await openSupplierCase(item.id);if(live())byId('supplier-cases').scrollIntoView();}
      else{await openWorkItemDetail(item.id);if(live())byId('payment-work-item-detail').scrollIntoView();}
    }));
  }
  if(canWorkItem('assign')){
    async function showCredentials(before){
      const page=await financeApi('/operations/triage/credential-events'+(before?'?before='+before:''));if(!live())return;
      root.replaceChildren(element('h3','Credential administration'),labeledSource('Database principal and changes to grants',page.items));
      if(page.nextBefore)root.append(billingButton('Earlier changes',()=>showCredentials(page.nextBefore)));
    }
    toolbar.append(billingButton('Credential audit',()=>showCredentials()));
  }
  if(!result.items.length)root.append(element('p','No open cases in this queue.'));
  if(result.nextCursor)root.append(billingButton('More cases',()=>displayTriage(queue,result.nextCursor)));
}
byId('triage-start').addEventListener('click',()=>showErrors(()=>displayTriage()));
