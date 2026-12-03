import {evidenceDigest} from './gateway-balance-evidence.js';
import {paymentReviewPacket} from './payment-investigation-review.js';
import {outcomes,incidentTools,type Outcome,type Tool,type InvestigationTrace} from './payment-investigation-protocol.js';

export type Arm='rules'|'assisted';
type ComparisonRow={id:string;trace:InvestigationTrace};
type Comparison={evaluationMode:string;datasetSha256:string;cases:ComparisonRow[];comparison:{cases:ComparisonRow[]}};
export async function pilotPacket(value:Comparison,cohort:'A'|'B') {
  const packet=await paymentReviewPacket();
  if(!['simulated-labels','human-labels-frozen'].includes(value.evaluationMode)||!value.comparison||
    value.cases.length!==12||value.comparison.cases.length!==12)throw new Error('Supply a paired PI-01 through PI-12 comparison');
  const rows=packet.cases.map((c,index)=>{
    const arm:Arm=(index%2===0)===(cohort==='A')?'rules':'assisted';
    const baseline=value.cases.filter(r=>r.id===c.id),candidate=value.comparison.cases.filter(r=>r.id===c.id);
    if(baseline.length!==1||candidate.length!==1)throw new Error('Incomplete or duplicated comparison case');
    const selected=arm==='rules'?baseline[0]!:candidate[0]!;
    if(selected.trace.input.subject!==c.id||selected.trace.input.incident!==c.incident)throw new Error('Comparison belongs to a different case');
    const advice=selected.trace.acceptedRecommendation;
    const evidence=selected.trace.events.flatMap(e=>e.type==='read'?[e.evidence]:[]);
    const citations=advice?.citations.map(id=>{const e=evidence.find(r=>r.id===id);if(!e)throw new Error('Broken recommendation citation');return e.tool;})??[];
    // The browser receives only the assigned method, the public observations and the accepted proposal.
    return {id:c.id,incident:c.incident,arm,observations:c.observations,tools:incidentTools[c.incident],
      suggestion:advice?{outcome:advice.outcome,citations}:null,recordedInferenceMs:selected.trace.durationMs};
  });
  // Rotate the order to avoid giving both cohorts exactly the same start and end cases.
  const cases=cohort==='A'?rows:[...rows.slice(6),...rows.slice(0,6)];
  const body={protocol:'payment-operator-pilot-v1',cohort,comparisonMode:value.evaluationMode,
    comparisonDigest:evidenceDigest(value),cases,outcomes};
  return {...body,packetDigest:evidenceDigest(body)};
}
export type PilotPacket=Awaited<ReturnType<typeof pilotPacket>>;
export type PilotDecision={id:string;arm:Arm;choice:Outcome|null;supports:Tool[];reads:Tool[];wallMs:number;visibleMs:number;
  changed:number;escalated:boolean;skipped:boolean};
export type PilotSession={protocol:string;packetDigest:string;cohort:'A'|'B';participant:string;provenance:'human-self-declared'|'automated-simulation';
  consent:boolean;completed:boolean;rows:PilotDecision[]};
export function validatePilot(packet:PilotPacket,s:Partial<PilotSession>) {
  if(s.protocol!==packet.protocol||s.packetDigest!==packet.packetDigest||s.cohort!==packet.cohort||s.consent!==true||
    typeof s.participant!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,39}$/.test(s.participant)||
    !['human-self-declared','automated-simulation'].includes(s.provenance??'')||typeof s.completed!=='boolean'||!Array.isArray(s.rows)||
    s.rows.length>packet.cases.length||s.completed!==(s.rows.length===packet.cases.length))throw new Error('Invalid participant record or packet identity');
  s.rows.forEach((r,i)=>{
    const c=packet.cases[i]!;
    if(!r||r.id!==c.id||r.arm!==c.arm||typeof r.skipped!=='boolean'||typeof r.escalated!=='boolean'||
      (!r.skipped&&!outcomes.includes(r.choice as Outcome))||(r.skipped&&r.choice!==null)||
      !Array.isArray(r.reads)||new Set(r.reads).size!==r.reads.length||!r.reads.every(t=>(c.tools as readonly Tool[]).includes(t))||
      !Array.isArray(r.supports)||new Set(r.supports).size!==r.supports.length||!r.supports.every(t=>r.reads.includes(t))||
      !Number.isInteger(r.changed)||r.changed<0||r.changed>1000||typeof r.wallMs!=='number'||typeof r.visibleMs!=='number'||
      !Number.isFinite(r.wallMs)||!Number.isFinite(r.visibleMs)||r.visibleMs<0||r.wallMs<r.visibleMs||r.wallMs>24*3600*1000)throw new Error('Invalid event in '+c.id);
  });
  return s as PilotSession;
}

type Label={id:string;references:{outcome:Outcome;witnesses:{tool:Tool}[]}[]};
export function summarizePilot(packets:PilotPacket[],sessions:PilotSession[],labels?:Label[]) {
  if(new Set(sessions.map(s=>s.participant)).size!==sessions.length)throw new Error('Participant IDs must be distinct across cohorts and sessions');
  const digest=new Set(packets.map(p=>p.comparisonDigest));if(digest.size!==1)throw new Error('Mixing comparisons is not supported');
  const rows=sessions.flatMap(s=>{
    const p=packets.find(p=>p.packetDigest===s.packetDigest);if(!p)throw new Error('Unknown packet');
    validatePilot(p,s);
    return s.rows.map((r,i)=>{
      const c=p.cases[i]!,label=labels?.find(l=>l.id===r.id);
      const correct=label?label.references.some(ref=>ref.outcome===r.choice&&ref.witnesses.every(w=>r.supports.includes(w.tool))&&r.supports.length===ref.witnesses.length):null;
      return {...r,provenance:s.provenance,participant:s.participant,cohort:s.cohort,correct,changedFromAdvice:c.suggestion?r.choice!==c.suggestion.outcome:null};
    });
  });
  const median=(n:number[])=>{if(!n.length)return null;const a=n.sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]!+a[Math.floor(a.length/2)]!)/2;};
  const groups=['human-self-declared','automated-simulation'].map(provenance=>({provenance,
    participants:sessions.filter(s=>s.provenance===provenance).length,completed:sessions.filter(s=>s.provenance===provenance&&s.completed).length,
    arms:(['rules','assisted'] as const).map(arm=>{
      const cases=rows.filter(r=>r.provenance===provenance&&r.arm===arm);
      return {arm,n:cases.length,correct:labels?cases.filter(r=>r.correct===true).length:null,skipped:cases.filter(r=>r.skipped).length,
        escalated:cases.filter(r=>r.escalated).length,changedFromAdvice:cases.filter(r=>r.changedFromAdvice===true).length,
        selectionChanges:cases.reduce((s,r)=>s+r.changed,0),medianVisibleMs:median(cases.map(r=>r.visibleMs)),medianWallMs:median(cases.map(r=>r.wallMs))};
    })}));
  return {groups,scoring:labels?'Externally reviewed frozen reference paths.':'No frozen human labels supplied; correctness unscored.',
    timing:'Browser task time on prerecorded evidence and recommendations. Inference latency is not participant work time.',rows};
}
