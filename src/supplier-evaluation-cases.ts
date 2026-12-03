import {reconcileUsage,type BillingBasis,type BillingTerms,type BuyerPurchase,type ServiceEvidence,type UsageLine} from './supplier-billing.js';

const cases=[
  {id:'01',description:'Retry with one accepted result and two recorded executions',delivery:['r1'],execution:['e1','e2'],expected:['review-charge','accept-match']},
  {id:'02',description:'Both sources incomplete',delivery:null,execution:null,expected:['ask-delivery','ask-execution']},
  {id:'03',description:'Only the execution export is complete',delivery:null,execution:['e1'],expected:['ask-delivery','review-charge']},
  {id:'04',description:'Only the delivery export is complete',delivery:['r1','r2'],execution:null,expected:['accept-match','ask-execution']},
  {id:'05',description:'Buyer receipt conflicts with a complete empty delivery log',delivery:[],execution:['e1','e2'],expected:['review-source-conflict','accept-match']},
  {id:'06',description:'Invoice supplied without any corresponding enterprise purchase',delivery:null,execution:null,external:true,expected:['ask-request-link','ask-request-link']},
] as const;
export function supplierEvaluationCases() {
  return cases.flatMap(c=>(['successful-delivery','execution'] as BillingBasis[]).map((basis,index)=>{
    const requestId='90000000-0000-4000-a000-0000000000'+c.id;
    const terms:BillingTerms={basis,version:'agreement-'+(index+1),unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00.000Z',
      clause:basis==='successful-delivery'?'Charge once per distinct successfully delivered result. An unsuccessful retry has no delivery fee.':
      'Charge each separately completed execution, including a retry when it actually executed. Execution evidence is required.'};
    const proof=(kind:ServiceEvidence['kind'],entries:readonly string[]|null):ServiceEvidence=>({kind,id:kind==='execution-log'?'12':'13',revision:1,
      coverage:entries===null?'partial':'complete',sourceRef:kind+'/january',sourceDigest:(kind==='execution-log'?'b':'a').repeat(64),
      entries:entries===null?[]:[...entries],observedAt:'2025-01-31T00:00:00Z'});
    const purchase:BuyerPurchase={requestId,taskId:'task-'+c.id,authorizedAt:'2025-01-05T00:00:00Z',authorizedAmount:'1000',budgetStatus:'spent',
      paid:'1000',transferId:'transfer-'+c.id,batchHash:'batch-'+c.id,refunded:null,refundHash:null,delivered:true,commitment:true,sellerStored:true,dispute:null,
      evidence:[proof('execution-log',c.execution),proof('delivery-receipt',c.delivery)]};
    const lines:UsageLine[]=['a','b'].map(lineId=>({lineId,requestId,units:1,amount:'1000',note:'The supplier lists the second call as a retry.'}));
    const [item]=reconcileUsage(terms,lines,'external' in c?[]:[purchase]).items;
    return {id:'FEE-'+c.id+'-'+(index+1),pair:c.id,description:c.description,terms,item:item!,expected:c.expected[index]!,
      relevant:'external' in c?null:basis==='execution'?'execution-log':'delivery-receipt'};
  }));
}
