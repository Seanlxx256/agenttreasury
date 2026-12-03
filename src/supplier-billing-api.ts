import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {replyKinds} from './supplier-party-replies.js';
import { PaymentError } from './payments.js';
import { feePolicyVersion, investigateFee, ruleFeeInvestigator } from './supplier-fee-investigation.js';
import { investigateConditionalFee } from './conditional-fee-investigation.js';
import { fewShotClauseVersion,extendedClauseVersion,selectClauseFewShot,selectClauseLexical,selectClauseExtendedLexical } from './contract-evidence-planners.js';
import {meterUnits,investigateMeteredFee} from './metered-fees.js';
import {createFeeHandoff,feeHandoffs,readFeeHandoff} from './supplier-review-handoffs.js';
import { recordAgreementAttachment, originalAgreement, recordPartyReply, partyReplyHistory, importStatement, listStatements, readStatement, recordBillingTerms, recordQuantityMeter, recordFeeDecision, recordServiceEvidence, refreshStatement } from './supplier-billing-store.js';
import { readAdvisoryRuns, runAdvisory } from './operator-advisory-runs.js';
import { responseSignal } from './operator-model-admission.js';
import { organizationSpend,organizationSpendActivity,previewSupplierPolicy } from './organization-spend.js';
import { listFeeCases,feeCaseDetail,feeCaseHistory,updateFeeCase } from './supplier-fee-cases.js';
import { requireWorkItemPermission, type WorkItemActor } from './work-item-access.js';

const uuid={type:'string',pattern:'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'};
const num={type:'string',pattern:'^[1-9][0-9]{0,17}$'};
const ref={type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,95}$'};
const when={type:'string',format:'date-time',maxLength:40};
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:'object',additionalProperties:false,required,properties});
const note=(maxLength:number)=>({type:'string',minLength:1,maxLength,pattern:'\\S'});
const ids=object({id:num,reviewId:num,requestId:uuid});
type LineParams={id:string;reviewId:string;requestId:string};
const page=object({before:num},[]);
const header={ 'Cache-Control':'no-store' };

export function registerSupplierBilling(app:FastifyInstance,pool:Pool,auth:(req:FastifyRequest)=>Promise<WorkItemActor>) {
  const base='/finance/operations/supplier-billing',merchant=base+'/merchants/:merchantId';
  const merchantParams=object({merchantId:uuid}),statement=base+'/statements/:id';
  const line=statement+'/reviews/:reviewId/items/:requestId';
  app.post<{Params:LineParams;Body:{attempt:string;advisoryId?:string}}>(line+'/handoffs',{schema:{params:ids,body:object({attempt:ref,advisoryId:num},['attempt'])}},
    async(req,reply)=>{const r=await createFeeHandoff(pool,await auth(req),req.params,req.body);return reply.headers(header).code(r.created?201:200).send(r);});
  app.get<{Params:LineParams;Querystring:{before?:string}}>(line+'/handoffs',{schema:{params:ids,querystring:page}},
    async(req,reply)=>{reply.headers(header);return feeHandoffs(pool,await auth(req),req.params,req.query.before);});
  app.get<{Params:{id:string}}>(base+'/handoffs/:id',{schema:{params:object({id:num})}},
    async(req,reply)=>{reply.headers(header);return readFeeHandoff(pool,await auth(req),req.params.id);});
  const partyPath=statement+'/items/:requestId/party-replies',partyParams=object({id:num,requestId:uuid});
  app.get<{Params:{id:string;requestId:string};Querystring:{before?:string}}>(partyPath,{schema:{params:partyParams,querystring:page}},
    async(req,reply)=>{reply.headers(header);return partyReplyHistory(pool,await auth(req),req.params.id,req.params.requestId,req.query.before);});
  const timeline=object({originalRef:ref,repeatRef:ref,originalAt:when,repeatAt:when,trigger:{enum:['timeout','manual','provider-retry','unknown']}});
  const credit=object({memoRef:ref,lineIds:{type:'array',items:ref,minItems:1,maxItems:100},amountUnits:{type:'string',pattern:'^(0|[1-9][0-9]{0,27})$'},
    asset:{const:'USDC'},state:{enum:['requested','issued','voided']}});
  const nullableTime={anyOf:[when,{type:'null'}]};
  const documents={
    'retry-timeline':timeline,'credit-memo':credit,
    'plan-configuration':object({requestId:uuid,accountPlan:ref,configurationRef:ref,effectiveFrom:when,effectiveUntil:nullableTime}),
    'provider-price':object({requestId:uuid,resourceRef:ref,currency:{type:'string',pattern:'^[A-Z]{3,6}$'},
      price:{anyOf:[{type:'string',pattern:'^(0|[1-9][0-9]{0,23})([.][0-9]{1,12})?$'},{type:'null'}]},
      state:{enum:['estimated','final']},postedAt:nullableTime}),
    'dedup-retention':object({requestId:uuid,operationKeyRef:ref,originalAttempt:ref,repeatAttempt:ref,originalAt:when,repeatAt:when,
      stateAtRetry:{enum:['retained','evicted','unknown']}})
  };
  for(const kind of replyKinds){
    app.post<{Params:{id:string;requestId:string};Body:Parameters<typeof recordPartyReply>[5]}>(partyPath+'/'+kind,{bodyLimit:50_000,schema:{
      params:partyParams,body:object({party:{enum:['buyer','merchant']},revision:{type:'integer',minimum:1,maximum:2147483647},
        coverage:{enum:['partial','complete']},sourceRef:ref,observedAt:when,document:documents[kind]})
    }},async(req,reply)=>{
      const r=await recordPartyReply(pool,await auth(req),req.params.id,req.params.requestId,kind,req.body);
      return reply.headers(header).code(r.created?201:200).send(r);
    });
  }
  const network={enum:['arcTestnet','arc']};
  const day={type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'};
  app.get<{Querystring:{status?:'open'|'resolved';before?:string}}>(base+'/cases',{schema:{querystring:object({status:{enum:['open','resolved']},before:num},[])}},
    async(req,reply)=>{reply.headers(header);return listFeeCases(pool,await auth(req),req.query.status??'open',req.query.before);});
  app.get<{Params:{id:string}}>(base+'/cases/:id',{schema:{params:object({id:num})}},async(req,reply)=>{
    reply.headers(header);return feeCaseDetail(pool,await auth(req),req.params.id);});
  for(const kind of ['events','decisions'] as const){
    app.get<{Params:{id:string};Querystring:{before?:string}}>(base+'/cases/:id/'+kind,{schema:{params:object({id:num}),querystring:page}},
      async(req,reply)=>{reply.headers(header);return feeCaseHistory(pool,await auth(req),req.params.id,kind,req.query.before);});
  }
  app.post<{Params:{id:string};Body:Parameters<typeof updateFeeCase>[3]}>(base+'/cases/:id/transitions',{schema:{params:object({id:num}),
    body:object({expectedVersion:{type:'integer',minimum:1,maximum:2147483647},action:{enum:['follow-up','link-work-item','resolve','acknowledge-correction']},note:note(1000),
      reviewId:num,workItemId:num},['expectedVersion','action','note','reviewId'])}},async(req,reply)=>{
        reply.headers(header);return updateFeeCase(pool,await auth(req),req.params.id,req.body);
  });
  app.get<{Querystring:Parameters<typeof organizationSpend>[2]}>(base+'/spending',{schema:{querystring:object({from:day,until:day,network},['from','until'])}},
    async(req,reply)=>{reply.headers(header);return organizationSpend(pool,await auth(req),req.query);});
  app.get<{Querystring:Parameters<typeof organizationSpendActivity>[2]}>(base+'/spending/activity',{schema:{querystring:object({
    from:day,until:day,network,agentId:uuid,taskId:uuid,merchantId:uuid,cursor:{type:'string',minLength:1,maxLength:600,pattern:'^[A-Za-z0-9_-]+$'}
  },['from','until'])}},async(req,reply)=>{reply.headers(header);return organizationSpendActivity(pool,await auth(req),req.query);});
  app.post<{Params:{merchantId:string};Body:Parameters<typeof previewSupplierPolicy>[3]}>(merchant+'/policy-preview',
    {schema:{params:merchantParams,body:object({from:day,until:day,network,dailyCap:{type:'string',pattern:'^(0|[1-9][0-9]{0,27})$'}},['from','until','dailyCap'])}},
    async(req,reply)=>{reply.headers(header);return previewSupplierPolicy(pool,await auth(req),req.params.merchantId,req.body);});
  const quantity={type:'string',pattern:'^(0|[1-9][0-9]{0,27})$'},unit={enum:[...meterUnits]};
  const meter=object({unit,perQuantity:{type:'string',pattern:'^[1-9][0-9]{0,27}$'},rounding:{enum:['up-per-request','down-per-request','nearest-half-up-per-request']}});
  app.post<{Params:{merchantId:string};Body:Parameters<typeof recordQuantityMeter>[3]}>(merchant+'/quantity-readings',{bodyLimit:200_000,schema:{params:merchantParams,
    body:object({requestId:uuid,party:{enum:['buyer','merchant']},unit,revision:{type:'integer',minimum:1,maximum:2147483647},
      coverage:{enum:['complete','partial']},sourceRef:ref,observedAt:when,entries:{type:'array',maxItems:1000,items:object({key:ref,quantity})}})}},
    async(req,reply)=>{const result=await recordQuantityMeter(pool,await auth(req),req.params.merchantId,req.body);
      return reply.headers(header).code(result.created?201:200).send(result);});
  const source=object({reference:ref,text:note(40000),sha256:{type:'string',pattern:'^[A-Fa-f0-9]{64}$'},baseStart:{type:'integer',minimum:0,maximum:160000},
    qualificationStarts:{type:'array',maxItems:8,items:object({id:ref,start:{type:'integer',minimum:0,maximum:160000}})}},['reference','text']);
  app.post<{Params:{merchantId:string;version:string;clauseId:string};Body:Parameters<typeof recordAgreementAttachment>[5]}>(
    merchant+'/terms/:version/clauses/:clauseId/attachment',{bodyLimit:48_000,schema:{params:object({merchantId:uuid,version:ref,clauseId:ref}),
      body:object({reference:note(100),text:note(8192),quote:note(500),sha256:{type:'string',pattern:'^[0-9a-fA-F]{64}$'},
        quoteStart:{type:'integer',minimum:0,maximum:8192}},['reference','text','quote'])}},
    async(req,reply)=>{const r=await recordAgreementAttachment(pool,await auth(req),req.params.merchantId,req.params.version,req.params.clauseId,req.body);
      return reply.headers(header).code(r.created?201:200).send(r);});
  app.get<{Params:{merchantId:string;version:string}}>(merchant+'/terms/:version/source',{schema:{params:object({merchantId:uuid,version:ref})}},
    async(req,reply)=>{reply.headers(header);return originalAgreement(pool,await auth(req),req.params.merchantId,req.params.version);});
  app.post<{Params:{merchantId:string};Body:Parameters<typeof recordBillingTerms>[3]}>(merchant+'/terms',{bodyLimit:200_000,schema:{params:merchantParams,
    body:object({version:ref,source,meter,investigationProfile:{enum:['core','extended','rules-only']},basis:{enum:['execution','successful-delivery','metered-usage']},unitPrice:{type:'string',pattern:'^[1-9][0-9]{0,27}$'},effectiveFrom:when,clause:note(1000),
      qualifications:{type:'array',maxItems:8,items:object({id:ref,text:note(500),requiredAttachment:note(100)},['id','text'])}},['version','basis','unitPrice','effectiveFrom','clause'])}},
    async(req,reply)=>{const result=await recordBillingTerms(pool,await auth(req),req.params.merchantId,req.body);
      return reply.headers(header).code(result.created?201:200).send(result);});
  app.post<{Params:{merchantId:string};Body:Parameters<typeof recordServiceEvidence>[3]}>(merchant+'/service-evidence',{bodyLimit:160_000,schema:{params:merchantParams,
    body:object({requestId:uuid,kind:{enum:['delivery-receipt','execution-log']},revision:{type:'integer',minimum:1,maximum:2147483647},
      coverage:{enum:['partial','complete']},sourceRef:ref,observedAt:when,entries:{type:'array',items:ref,maxItems:1000}})}},
    async(req,reply)=>{const result=await recordServiceEvidence(pool,await auth(req),req.params.merchantId,req.body);
      return reply.headers(header).code(result.created?201:200).send(result);});
  app.post<{Params:{merchantId:string};Body:Parameters<typeof importStatement>[3]}>(merchant+'/statements',{bodyLimit:600_000,schema:{params:merchantParams,
    body:object({reference:ref,version:ref,start:when,end:when,supersedesId:num,correctionReason:note(1000),lines:{type:'array',maxItems:1000,items:object({
      lineId:ref,requestId:uuid,units:{type:'integer',minimum:0,maximum:9007199254740991},amount:{type:'string',pattern:'^(0|[1-9][0-9]{0,27})$'},note:note(280)},
      ['lineId','requestId','units','amount'])}},['reference','version','start','end','lines'])}},
    async(req,reply)=>{const result=await importStatement(pool,await auth(req),req.params.merchantId,req.body);
      return reply.headers(header).code(result.created?201:200).send(result);});
  app.get<{Querystring:{before?:string}}>(base+'/statements',{schema:{querystring:page}},async(req,reply)=>{
    reply.headers(header);return listStatements(pool,await auth(req),req.query.before);});
  app.get<{Params:{id:string};Querystring:{reviewId?:string}}>(statement,{schema:{params:object({id:num}),querystring:object({reviewId:num},[])}},
    async(req,reply)=>{reply.headers(header);return readStatement(pool,await auth(req),req.params.id,req.query.reviewId);});
  app.post<{Params:{id:string}}>(statement+'/reviews',{schema:{params:object({id:num}),body:object({})}},
    async(req,reply)=>{reply.headers(header);return refreshStatement(pool,await auth(req),req.params.id);});
  app.post<{Params:LineParams;Body:{action:'accept'|'inquire'|'escalate';reason:string}}>(line+'/decisions',{schema:{params:ids,
    body:object({action:{enum:['accept','inquire','escalate']},reason:note(1000)})}},async(req,reply)=>{
    const {id,reviewId,requestId}=req.params;
    const r=await recordFeeDecision(pool,await auth(req),id,reviewId,requestId,req.body.action,req.body.reason);
    return reply.headers(header).code(r.created?201:200).send(r);});
  async function reviewFor(actor:WorkItemActor,p:LineParams) {
    const {review}=await readStatement(pool,actor,p.id,p.reviewId);
    const item=review.report.items.find(i=>i.requestId===p.requestId);
    if(!item) throw new PaymentError(404,'BILLING_ITEM_NOT_FOUND');
    return {terms:review.report.terms,item};
  }
  const parent=(p:LineParams)=>({kind:'supplier-review' as const,id:p.reviewId,subject:p.requestId});
  app.get<{Params:LineParams;Querystring:{before?:string}}>(line+'/investigations',{schema:{params:ids,querystring:page}},async(req,reply)=>{
    const actor=await auth(req);await reviewFor(actor,req.params);reply.headers(header);
    return readAdvisoryRuns(pool,actor,parent(req.params),req.query.before);});
  app.post<{Params:LineParams;Body:{planner:'rules'|'model';attempt:string}}>(line+'/investigations',{schema:{params:ids,body:object({planner:{enum:['rules','model']},attempt:ref})}},
    async(req,reply)=>{
      const actor=await auth(req);requireWorkItemPermission(actor,'open');
      const {terms,item}=await reviewFor(actor,req.params);
      const conditional=!!terms.qualifications?.length && !!item.purchase;
      const measured=terms.basis==='metered-usage';
      const profile=terms.investigationProfile ?? (process.env.SUPPLIER_CONTRACT_EVIDENCE_PROFILE==='extended'?'extended':'core');
      const extended=profile==='extended';
      const rules=extended?selectClauseExtendedLexical:selectClauseLexical;
      const attachmentVersion=terms.qualifications?.some(q=>q.requiredAttachment)?'-attachment-v2':'';
      const useModel=conditional && profile!=='rules-only' && req.body.planner==='model';
      const model=useModel?(process.env.SUPPLIER_CONTRACT_MODEL||process.env.GATEWAY_WORK_ITEM_MODEL):undefined;
      if (useModel && !model) throw new PaymentError(409,'WORK_ITEM_MODEL_DISABLED');
      const cancel=responseSignal(reply);
      try {
        const r=await runAdvisory(pool,actor,parent(req.params),{attempt:req.body.attempt,planner:useModel?'model':'rules',
          algorithm:measured?'metered-fee-evidence-v1':conditional?(extended?extendedClauseVersion+(useModel?'-model':'-rules'):useModel?fewShotClauseVersion:'contract-evidence-lexical-v2')+attachmentVersion:feePolicyVersion+(req.body.planner==='model'?'-routed':''),model},cancel.signal,async signal=>{
            const trace=measured?investigateMeteredFee(req.params.reviewId,terms,item):conditional ? await investigateConditionalFee(req.params.reviewId,terms,item,model?selectClauseFewShot(model,fetch,extended):rules,signal)
              : await investigateFee(req.params.reviewId,terms,item,ruleFeeInvestigator,signal);
            return {...trace,requestedPlanner:req.body.planner,modelInvoked:useModel,investigationProfile:conditional?profile:null};
          });
        return reply.headers(header).code(r.run.status==='running'?202:r.created?201:200).send(r);
      } finally {cancel.dispose();}
    });
}
