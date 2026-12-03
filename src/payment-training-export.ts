import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {paymentReviewPacket} from './payment-investigation-review.js';
import {incidentTools,investigate,maxReads,outcomes,type Incident,type Observation,type Outcome,type Tool} from './payment-investigation-protocol.js';
import {investigationModelPrompt} from './payment-investigation-model.js';

type TrainingCase={id:string;family:string;incident:Incident;observations:Record<string,{status:string;data?:unknown}>;
  checks:Tool[];outcome:Outcome;citations:Tool[];reviewer:string;purpose:'training';reviewedAt:string;approvedForTraining:true};
type TrainingData={provenance:'human-reviewed'|'simulation';cases:TrainingCase[]};
const identifier=/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;
function plain(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
export async function prepareTraining(data:TrainingData){
  if(!plain(data)||!['human-reviewed','simulation'].includes(data.provenance)||!Array.isArray(data.cases)||data.cases.length>10000)throw new Error('Invalid training dataset');
  const holdout=await paymentReviewPacket(),ids=new Set(holdout.cases.map(c=>c.id)),signatures=new Set(holdout.cases.map(c=>evidenceDigest([c.incident,c.observations])));
  const usedIds=new Set<string>(),signatureOwners=new Map<string,string>(),families=new Set<string>();
  const normalized=[];
  for(const c of data.cases){
    if(!plain(c)||!identifier.test(c.id)||!identifier.test(c.family)||ids.has(c.id)||/^PI-/i.test(c.family)||usedIds.has(c.id)||
       c.purpose!=='training'||c.approvedForTraining!==true||!identifier.test(c.reviewer)||!Number.isFinite(Date.parse(c.reviewedAt))||
       Date.parse(c.reviewedAt)>Date.now()||!Object.hasOwn(incidentTools,c.incident)||!plain(c.observations)||!outcomes.includes(c.outcome)||
       !Array.isArray(c.citations)||!c.citations.length||new Set(c.citations).size!==c.citations.length||
       !Array.isArray(c.checks)||!c.checks.length||c.checks.length>maxReads||new Set(c.checks).size!==c.checks.length||
       c.citations.some(t=>!c.checks.includes(t)))throw new Error('Invalid reviewed training case or held-out identifier');
    const allowed=incidentTools[c.incident] as readonly string[];
    if(c.checks.some(t=>!allowed.includes(t))||Object.keys(c.observations).some(t=>!allowed.includes(t)))throw new Error('Tool outside the teaching case');
    for(const o of Object.values(c.observations)){
      if(!plain(o)||!['ok','missing','unavailable','stale','wrong-subject'].includes(o.status)||
        Object.keys(o).some(k=>!['status','data'].includes(k))||(o.status==='ok')!==('data' in o))throw new Error('Invalid teaching observation');
    }
    const identity=evidenceDigest([c.incident,c.observations]);
    if(signatures.has(identity))throw new Error('Training case matches a protected PI evaluation case');
    if(signatureOwners.has(identity))throw new Error('Duplicated training evidence');
    usedIds.add(c.id);families.add(c.family);signatureOwners.set(identity,c.family);
    const messages:{messages:{role:string;content:string}[]}[]=[];let index=0;
    const subject='training-purchase',revision='training-v1';
    const trace=await investigate({incident:c.incident,subject,revision},async<T extends Tool>(tool:T)=>{
      const o=c.observations[tool]??{status:'missing'};
      return {subject:o.status==='wrong-subject'?'other':subject,revision:o.status==='stale'?'older':revision,sourceRef:'training:'+tool,
        ...(o.status==='ok'?{status:'ok',data:o.data}:{status:o.status==='missing'?'missing':'unavailable'})} as Observation<T>;
    },async view=>{
      const decision=index<c.checks.length?{action:'read',tool:c.checks[index]}:
        {action:'finish',outcome:c.outcome,citations:c.citations.map(t=>view.evidence.find(e=>e.tool===t)?.id)};
      index++;
      // Only structured observed facts reach model examples. Raw record identifiers, notes, participant IDs and private deliberation are omitted.
      const evidence=view.evidence.map(e=>{
        const {sourceRef,...rest}=e;
        if(rest.tool==='authorization' && rest.status==='ok' && rest.data && 'authorizedRecipient' in rest.data){
          const same=rest.data.authorizedRecipient===rest.data.observedRecipient;
          return {...rest,data:{authorizedRecipient:'recipient-a',observedRecipient:same?'recipient-a':'recipient-b'}};
        }
        return rest;
      });
      const input={incident:view.incident,availableTools:view.availableTools,remainingReads:view.remainingReads,evidence};
      messages.push({messages:[{role:'system',content:investigationModelPrompt},{role:'user',content:JSON.stringify(input)},{role:'assistant',content:JSON.stringify(decision)}]});
      return {decision};
    });
    if(trace.stop!=='finished'||!trace.acceptedRecommendation||trace.events.some(e=>e.type==='read'&&e.failure))throw new Error('Rejected or unsupported teaching trajectory: '+c.id);
    normalized.push({family:c.family,messages});
  }
  // Split entire source families. A small collection with one family cannot provide a clean validation split.
  const ordered=[...families].sort((a,b)=>evidenceDigest(a).localeCompare(evidenceDigest(b)));
  const validation=new Set(ordered.slice(0,ordered.length<2?0:Math.max(1,Math.round(ordered.length*.2))));
  const training=normalized.filter(c=>!validation.has(c.family)).flatMap(c=>c.messages),valid=normalized.filter(c=>validation.has(c.family)).flatMap(c=>c.messages);
  return {training,valid,manifest:{provenance:data.provenance,reviewedCases:data.cases.length,sourceFamilies:ordered.length,
    trainFamilies:ordered.filter(f=>!validation.has(f)),validationFamilies:[...validation],trainExamples:training.length,validationExamples:valid.length,
    eligibleForHumanDataExperiment:data.provenance==='human-reviewed'&&training.length>0&&valid.length>0,
    trainingSha256:evidenceDigest(training),validationSha256:evidenceDigest(valid),protectedPacket:holdout.dataset}};
}
async function main(){
  const {values}=parseArgs({options:{input:{type:'string'},output:{type:'string'}}});if(!values.output)throw new Error('Supply --output NEW_DIRECTORY [--input reviewed-training.json]');
  if(values.input&&(await stat(values.input)).size>10_000_000)throw new Error('Training input exceeds 10 MB');
  const data=values.input?JSON.parse(await readFile(values.input,'utf8')):{provenance:'human-reviewed',cases:[]};
  const r=await prepareTraining(data);await mkdir(values.output,{recursive:false});
  const save=(name:string,body:string)=>writeFile(join(values.output!,name),body,{flag:'wx',mode:0o600});
  if(r.manifest.eligibleForHumanDataExperiment||data.provenance==='simulation'){
    await save('train.jsonl',r.training.map(x=>JSON.stringify(x)+'\n').join(''));await save('validation.jsonl',r.valid.map(x=>JSON.stringify(x)+'\n').join(''));
  }
  await save('manifest.json',JSON.stringify(r.manifest,null,2)+'\n');console.log(JSON.stringify(r.manifest));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
