import {createHash} from 'node:crypto';
import {mkdir,readFile,stat,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs,isDeepStrictEqual} from 'node:util';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';
import {evidenceQuestions} from '../dist/src/conditional-fee-investigation.js';

const protocol='supplier-fee-operator-pilot-v1',arms=['unassisted','rules','agent'],cohorts=['A','B','C'];
const validAlias=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(value);
const check=(ok,message)=>{if(!ok)throw Error(message);};
const bounded=async(path,n)=>{check((await stat(path)).size<=n,'Input file exceeds the protocol limit');return readFile(path,'utf8');};
const save=(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
function presentation(trace){
  const terms=trace.observations.find(o=>o.ref.endsWith('/terms')),bill=trace.observations.find(o=>o.ref.endsWith('/bill'));
  check(terms&&bill&&terms.digest===evidenceDigest(terms.data)&&bill.digest===evidenceDigest(bill.data),'Broken source observation');
  const clauses=terms.data.clauses.map(c=>({id:c.id,text:c.text}));
  const notes=bill.data.statements.map(s=>s.text);
  check(clauses.length===2&&clauses[0].id==='p1'&&clauses[1].id==='p2'&&notes.length===1,'Pilot requires the neutral-paragraph comparison');
  return {clauses,dispute:notes[0]};
}
function suggestion(trace,shown){
  const r=trace.recommendation;
  if(!r)return null;
  check(trace.stop==='finished'&&trace.amountDecision==='withheld'&&evidenceQuestions.includes(r.question)&&
    shown.clauses.some(c=>c.id===r.clauseId&&c.text===r.quote)&&r.citations.every(ref=>trace.observations.some(o=>o.ref===ref)),
    'Advice is unsupported');
  return {outcome:r.question,citations:[r.clauseId]};
}
export async function prepareSupplierPilot(comparison,out){
  const metadata=JSON.parse(await bounded(join(comparison,'protocol.json'),100_000));
  check(metadata.neutralParagraphs===true&&metadata.model?.digest&&metadata.sets.length===1&&metadata.sets[0].count===12,'Expected a complete neutral comparison with an actual model');
  const raw=await bounded(join(comparison,'traces.jsonl'),12_000_000),traces=raw.trim().split('\n').map(s=>JSON.parse(s));
  const ids=[...new Set(traces.map(r=>r.id))].sort();
  check(ids.length===12&&traces.length===48,'Expected twelve cases and four recorded methods');
  const comparisons=ids.map(id=>{
    const rows=traces.filter(r=>r.id===id);check(new Set(rows.map(r=>r.method)).size===4,'Duplicated method');
    const records=rows.map(r=>presentation(r.trace));check(records.every(r=>isDeepStrictEqual(r,records[0])),'Methods saw different inputs');
    const source=records[0],forArm=method=>suggestion(rows.find(r=>r.method===method).trace,source);
    return {id,...source,suggestions:{unassisted:null,rules:forArm('extended-rules'),agent:forArm('extended-agent')}};
  });
  const sourceDigest=evidenceDigest(comparisons.map(({id,clauses,dispute})=>({id,clauses,dispute})));
  const traceSha256=createHash('sha256').update(raw).digest('hex');
  const assignments={},packets={},template=await readFile(new URL('../benchmarks/payment-operator-pilot-v1/pilot.html',import.meta.url),'utf8');
  await mkdir(out,{recursive:false});
  for(const [k,cohort] of cohorts.entries()){
    const rows=comparisons.map((c,i)=>{
      const arm=arms[(i+k)%3];
      return {arm,item:{id:c.id,incident:'Supplier fee',dispute:c.dispute,suggestion:c.suggestions[arm],tools:c.clauses.map(p=>p.id),
        observations:Object.fromEntries(c.clauses.map(p=>[p.id,{paragraph:p.id,text:p.text}]))}};
    });
    const rotated=[...rows.slice(4*k),...rows.slice(0,4*k)];
    const body={protocol,cohort,sourceDigest,cases:rotated.map(r=>r.item),outcomes:evidenceQuestions};
    const packet={...body,packetDigest:evidenceDigest(body)};
    assignments[cohort]=Object.fromEntries(rotated.map(r=>[r.item.id,r.arm]));packets[cohort]=packet;
    await writeFile(join(out,'cohort-'+cohort+'.html'),template.replace('__PILOT_DATA__',()=>JSON.stringify(packet).replaceAll('<','\\u003c')),{flag:'wx'});
  }
  const review={format:'supplier-fee-human-review-v1',sourceDigest,reviewer:'',independentlyReviewed:false,sawPrototypeAnswers:null,
    instructions:'Review the evidence yourself. Supply one or more acceptable {paragraph, document} pairs and a short reason for every case. Do not consult the cohort forms, model traces or author labels.',
    documents:evidenceQuestions,cases:comparisons.map(({id,clauses,dispute})=>({id,clauses,dispute,accepted:[],reason:''}))};
  await save(join(out,'blank-independent-review.json'),review);
  const reviewTemplate=await readFile(new URL('../benchmarks/supplier-source-routing-v1/independent-review.html',import.meta.url),'utf8');
  const encoded=JSON.stringify(review).replaceAll('<','\\u003c');
  await writeFile(join(out,'independent-review.html'),reviewTemplate.replace('__REVIEW_PACKET__',()=>encoded),{flag:'wx',mode:0o600});
  await save(join(out,'coordinator.json'),{protocol,traceSha256,model:metadata.model,sourceDigest,assignments,packets});
  await save(join(out,'manifest.json'),{protocol,traceSha256,sourceDigest,cohorts,numberOfCases:12,participants:0,
    distribution:'Each person receives one HTML file only. Keep coordinator data, source traces and reference labels separate.'});
}
function labelProjection(row){return {id:row.id,clauses:row.clauses,dispute:row.dispute};}
export function freezeSupplierReview(coordinator,form){
  check(form.format==='supplier-fee-human-review-v1'&&form.sourceDigest===coordinator.sourceDigest&&validAlias(form.reviewer)&&
    (form.reviewMode===undefined||form.reviewMode==='independent')&&(form.reviewStatus===undefined||form.reviewStatus==='complete')&&
    form.independentlyReviewed===true&&form.sawPrototypeAnswers===false&&Array.isArray(form.cases)&&form.cases.length===12&&
    evidenceDigest(form.cases.map(labelProjection))===coordinator.sourceDigest,'An independent completed review on the exact sources is required');
  const cases=form.cases.map(c=>{
    check(Array.isArray(c.accepted)&&c.accepted.length>=1&&c.accepted.length<=18&&typeof c.reason==='string'&&c.reason.trim().length>=10&&c.reason.length<=3000,
      'Supply acceptable references and a reason for '+c.id);
    const set=new Set();
    for(const pair of c.accepted){const key=pair.paragraph+'#'+pair.document;
      check(!set.has(key)&&c.clauses.some(p=>p.id===pair.paragraph)&&evidenceQuestions.includes(pair.document),'Invalid accepted pair in '+c.id);set.add(key);}
    return {id:c.id,accepted:c.accepted,reason:c.reason};
  });
  return {format:'supplier-fee-frozen-v1',sourceDigest:coordinator.sourceDigest,reviewSha256:evidenceDigest(form),
    reviewer:form.reviewer,cases,labelsSha256:evidenceDigest(cases),provenance:'Self-declared independent human; the custodian must verify the reviewer identity.'};
}
function validateSession(c,s){
  const packet=cohorts.includes(s?.cohort)?c.packets[s.cohort]:null;
  check(packet&&s.protocol===protocol&&s.packetDigest===packet.packetDigest&&s.consent===true&&validAlias(s.participant)&&
    ['human-self-declared','automated-simulation'].includes(s.provenance)&&Array.isArray(s.rows)&&s.rows.length<=12&&s.completed===(s.rows.length===12),
    'Invalid or mismatched participant session');
  for(const [i,r] of s.rows.entries()){
    const shown=packet.cases[i];
    check(r.id===shown.id&&r.arm===undefined&&Array.isArray(r.reads)&&Array.isArray(r.supports)&&new Set(r.reads).size===r.reads.length&&
      new Set(r.supports).size===r.supports.length&&r.reads.every(x=>shown.tools.includes(x))&&r.supports.every(x=>r.reads.includes(x))&&
      typeof r.escalated==='boolean'&&typeof r.skipped==='boolean'&&(r.skipped?r.choice===null:evidenceQuestions.includes(r.choice)&&r.supports.length>0)&&
      Number.isSafeInteger(r.changed)&&r.changed>=0&&r.changed<=1000&&Number.isSafeInteger(r.wallMs)&&Number.isSafeInteger(r.visibleMs)&&
      r.visibleMs>=0&&r.wallMs>=r.visibleMs&&r.wallMs<=86400000,'Invalid event for '+shown.id);
  }
}
const median=xs=>{if(!xs.length)return null;const a=xs.slice().sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
export function analyzeSupplierPilot(c,sessions,original,frozen){
  check(Boolean(original)===Boolean(frozen),'Original and frozen independent review are both required');
  if(original)check(isDeepStrictEqual(frozen,freezeSupplierReview(c,original)),'Frozen labels do not match the independent original');
  check(new Set(sessions.map(s=>s.participant)).size===sessions.length,'Repeated participant alias');
  const rows=[];
  for(const s of sessions){
    validateSession(c,s);check(!original||s.participant!==frozen.reviewer,'Independent reviewer cannot participate in the timed pilot');
    for(const [i,r] of s.rows.entries()){
      const item=c.packets[s.cohort].cases[i],accepted=frozen?.cases.find(x=>x.id===r.id).accepted;
      rows.push({...r,arm:c.assignments[s.cohort][r.id],participant:s.participant,cohort:s.cohort,provenance:s.provenance,
        correct:accepted?Boolean(!r.skipped&&r.supports.length===1&&accepted.some(p=>p.paragraph===r.supports[0]&&p.document===r.choice)):null,
        changedFromDraft:item.suggestion&&!r.skipped?(r.choice!==item.suggestion.outcome||!isDeepStrictEqual([...r.supports].sort(),[...item.suggestion.citations].sort())):null});
    }
  }
  const groups=['human-self-declared','automated-simulation'].map(provenance=>({provenance,participants:sessions.filter(s=>s.provenance===provenance).length,
    completed:sessions.filter(s=>s.provenance===provenance&&s.completed).length,arms:Object.fromEntries(arms.map(arm=>{
      const rs=rows.filter(r=>r.arm===arm&&r.provenance===provenance);
      return [arm,{n:rs.length,correct:frozen?rs.filter(r=>r.correct).length:null,skipped:rs.filter(r=>r.skipped).length,escalated:rs.filter(r=>r.escalated).length,
        changedFromDraft:rs.filter(r=>r.changedFromDraft===true).length,selectionEdits:rs.reduce((a,r)=>a+r.changed,0),medianVisibleMs:median(rs.map(r=>r.visibleMs)),medianWallMs:median(rs.map(r=>r.wallMs))}];
    }))}));
  return {protocol,sourceDigest:c.sourceDigest,reference:frozen?.labelsSha256??null,groups,rows,
    interpretation:'Descriptive, recorded browser task time. Treatments are counterbalanced. Independent labels and recruited participants are separate requirements for an efficacy claim.'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const {positionals:[action,...extra],values:v}=parseArgs({allowPositionals:true,options:{comparison:{type:'string'},coordinator:{type:'string'},output:{type:'string'},
      session:{type:'string',multiple:true},review:{type:'string'},frozen:{type:'string'}}});
    check(!extra.length&&v.output,'Supply one action and a new output');
    const json=async p=>JSON.parse(await bounded(p,2_000_000));
    if(action==='prepare'&&v.comparison)await prepareSupplierPilot(v.comparison,v.output);
    else if(action==='freeze'&&v.coordinator&&v.review)await save(v.output,freezeSupplierReview(await json(v.coordinator),await json(v.review)));
    else if(action==='analyze'&&v.coordinator)await save(v.output,analyzeSupplierPilot(await json(v.coordinator),await Promise.all((v.session??[]).map(json)),
      v.review?await json(v.review):null,v.frozen?await json(v.frozen):null));
    else throw Error('Use prepare, freeze or analyze with the corresponding comparison, coordinator, review or participant files.');
    console.log('Supplier operator study '+action+' complete.');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
