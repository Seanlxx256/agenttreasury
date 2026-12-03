import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {loadFrozenPaymentReview} from './payment-investigation-review.js';
import {pilotPacket,summarizePilot,validatePilot,type PilotSession,type PilotPacket} from './payment-operator-pilot.js';

async function json(path:string,max:number){if((await stat(path)).size>max)throw new Error('Input exceeds pilot file limit');return JSON.parse(await readFile(path,'utf8'));}
export async function operatorPilotCli(args:string[]) {
  const {positionals:[action,...extra],values}=parseArgs({args,allowPositionals:true,options:{comparison:{type:'string'},output:{type:'string'},
    session:{type:'string',multiple:true},review:{type:'string'},frozen:{type:'string'}}});
  if(extra.length||!values.comparison||!values.output)throw new Error('Supply prepare or analyze --comparison PAIRED.json --output NEW_PATH');
  const source=await json(values.comparison,12_000_000);
  const packets=await Promise.all((['A','B'] as const).map(c=>pilotPacket(source,c)));
  if(action==='prepare'&&!values.session&&!values.review&&!values.frozen){
    const template=await readFile(new URL('../../benchmarks/payment-operator-pilot-v1/pilot.html',import.meta.url),'utf8');
    await mkdir(values.output,{recursive:false});
    for(const p of packets){
      const embedded=JSON.stringify(p).replaceAll('<','\\u003c');
      await writeFile(join(values.output,'cohort-'+p.cohort+'.html'),template.replace('__PILOT_DATA__',()=>embedded),{flag:'wx'});
    }
    await writeFile(join(values.output,'manifest.json'),JSON.stringify({protocol:packets[0]!.protocol,mode:source.evaluationMode,
      comparisonDigest:packets[0]!.comparisonDigest,packets:packets.map(p=>({cohort:p.cohort,digest:p.packetDigest,count:p.cases.length})),
      humanSessionsCollected:0},null,2)+'\n',{flag:'wx'});
    return 'Prepared two counterbalanced offline forms. Collected participants: 0.';
  }
  if(action==='analyze'){
    if(!!values.review!==!!values.frozen)throw new Error('Supply both original and frozen human labels');
    const sessions:PilotSession[]=[];
    for(const path of values.session??[]){
      const value=await json(path,200_000),packet=packets.find(p=>p.packetDigest===value.packetDigest);
      if(!packet)throw new Error('Participant submission belongs to a different pilot');sessions.push(validatePilot(packet,value));
    }
    const labels=values.review&&values.frozen?await loadFrozenPaymentReview(values.review,values.frozen):null;
    const report=summarizePilot(packets,sessions,labels?.cases);
    await writeFile(values.output,JSON.stringify({...report,labelProvenance:labels?.provenance??null},null,2)+'\n',{flag:'wx',mode:0o600});
    return 'Analyzed '+sessions.length+' participant files. '+report.scoring;
  }
  throw new Error('Use prepare or analyze. Only analyze accepts participant and label files.');
}
export function simulatedPilotSession(p:PilotPacket):PilotSession{
  return {protocol:p.protocol,packetDigest:p.packetDigest,cohort:p.cohort,participant:'synthetic-'+p.cohort,
    provenance:'automated-simulation',consent:true,completed:true,rows:p.cases.map(c=>({id:c.id,arm:c.arm,
      choice:c.suggestion?.outcome??null,supports:c.suggestion?.citations??[],reads:c.suggestion?.citations??[],
      wallMs:1000,visibleMs:800,changed:0,escalated:false,skipped:!c.suggestion}))};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)operatorPilotCli(process.argv.slice(2)).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1;});
