import {createHash} from 'node:crypto';
import {createReadStream,constants} from 'node:fs';
import {lstat,mkdir,open,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
const format='agenttreasury.engineering-evidence.v1';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fileDigest(file){
  const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const before=await fd.stat();if(!before.isFile())throw Error('Only regular evidence files are permitted');
    const h=createHash('sha256'),rs=createReadStream('',{fd:fd.fd,autoClose:false});
    for await(const chunk of rs)h.update(chunk);
    const after=await fd.stat();
    if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw Error('File changed while hashing: '+file);
    return {bytes:after.size,sha256:h.digest('hex')};
  }finally{await fd.close();}
}
async function inventory(root){
  if(!(await lstat(root)).isDirectory())throw Error('Evidence must be a real directory');
  const result=[];
  async function walk(prefix){
    const directory=join(root,prefix);
    for(const name of (await readdir(directory)).sort()){
      const key=prefix?prefix+'/'+name:name,path=join(root,key),s=await lstat(path);
      if(s.isDirectory())await walk(key);
      else if(s.isFile())result.push({path:key,...await fileDigest(path)});
      else throw Error('Unexpected non-file in evidence: '+key);
    }
  }
  await walk('');return result;
}
async function outside(root,file){
  const dir=await realpath(root),parent=await realpath(dirname(file)),name=relative(dir,join(parent,basename(file)));
  if(!isAbsolute(name)&&name!=='..'&&!name.startsWith('..'+sep))throw Error('Store the seal outside the evidence directory');
}
export async function sealEvidence(root,file){
  root=resolve(root);file=resolve(file);await outside(root,file);
  const files=await inventory(root),total=files.reduce((n,f)=>n+f.bytes,0);
  const manifest={format,generatedAt:new Date().toISOString(),algorithm:'sha256',count:files.length,bytes:total,files};
  const raw=JSON.stringify(manifest,null,2)+'\n';await writeFile(file,raw,{flag:'wx',mode:0o600});
  return {count:files.length,bytes:total,manifestSha256:sha(raw)};
}
export async function verifyEvidence(root,file,pin){
  root=resolve(root);file=resolve(file);await outside(root,file);
  const raw=await readFile(file),hash=sha(raw);
  if(!/^[0-9a-f]{64}$/.test(pin??'')||hash!==pin)throw Error('Evidence manifest pin does not match');
  const signed=JSON.parse(raw),actual=await inventory(root);
  if(signed.format!==format||signed.algorithm!=='sha256'||signed.count!==actual.length||signed.bytes!==actual.reduce((n,f)=>n+f.bytes,0)||
    !Array.isArray(signed.files)||signed.files.length!==actual.length)throw Error('Evidence inventory differs');
  for(const [i,f] of actual.entries()){
    const anticipated=signed.files[i];
    if(anticipated?.path!==f.path||anticipated.bytes!==f.bytes||anticipated.sha256!==f.sha256)throw Error('Evidence differs: '+f.path);
  }
  return {verified:true,count:actual.length,bytes:signed.bytes,manifestSha256:hash};
}
export async function catalogEvidence(root,destination) {
  const records=(await readFile(join(root,'activity.jsonl'),'utf8')).split('\n').filter(Boolean).map(v=>JSON.parse(v));
  const rows=[],starts=new Map();
  for(const row of records){
    if(row.type==='run-start'){const r={name:row.name,start:row.utc,command:row.command,access:row.access};rows.push(r);starts.set(row.name,r);}
    if(row.type==='run-finish'){const v=starts.get(row.name)??{name:row.name};Object.assign(v,{finished:row.utc,exit:row.exit,log:row.log});}
  }
  const startUtc=s=>new Date(s.replace(' UTC','Z').replace(' ','T'));
  const utcTime=s=>s?s.slice(11,19):'—';
  const rel=path=>path.split('/').map(encodeURIComponent).join('/');
  const clean=s=>String(s??'').replaceAll('|','\\|').replaceAll('\n',' ');
  const intro=['# Four-hour run index','','Window: 2026-12-03 02:07:38–06:07:38 Asia/Shanghai. The table uses UTC. Commands, inspections, error details and explanations are in [the append-only activity journal](activity.jsonl) and linked files. An exit code describes that invocation. Several negative-control and environment-discovery commands are expected to fail; see the engineering report for interpretation.',
    '','| Start UTC | End UTC | Elapsed s | Exit | Run and output |','| --- | --- | ---: | ---: | --- |'];
  for(const r of rows){
    const times=r.start&&r.finished?Math.round((startUtc(r.finished)-startUtc(r.start))/1000):null;
    intro.push('| '+utcTime(r.start)+' | '+utcTime(r.finished)+' | '+(times??'—')+' | '+(r.exit??'pending')+' | '+(r.log?'['+clean(r.name)+']('+rel(r.log)+')':clean(r.name))+' |');
  }
  intro.push('','## Exact invocations','','The execution context column records the sandbox scope, where captured. Instrumentation, one-time review decisions and public fetches outside the common command wrapper remain separately recorded in the activity journal.','',
    '| Run | Execution context | Command |','| --- | --- | --- |');
  for(const r of rows)intro.push('| '+clean(r.name)+' | '+clean(r.access)+' | '+clean(r.command).replaceAll('<','&lt;').replaceAll('>','&gt;')+' |');
  intro.push('','## Engineering findings','','The following entries were explicitly added as findings or decisions at the time of work. See checkpoints.md and the engineering report for additional findings tied to tests.','');
  for(const r of records.filter(r=>['finding','decision','experimental-design'].includes(r.type)))intro.push('- '+r.utc+' — '+clean(r.finding??r.decision??r.rule??r.description??r.name));
  intro.push('','Journal records through the index cutoff: '+records.length+'. The outer seal includes later closeout events as well.','');
  await writeFile(destination,intro.join('\n'));
  return {recordCount:records.length,commands:rows.length,successful:rows.filter(r=>r.exit===0).length,nonzero:rows.filter(r=>typeof r.exit==='number'&&r.exit!==0).length,open:rows.filter(r=>r.exit===undefined).map(r=>r.name)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const {positionals:[action,...extra],values}=parseArgs({allowPositionals:true,options:{directory:{type:'string'},manifest:{type:'string'},output:{type:'string'},'expected-sha256':{type:'string'}}});
    if(extra.length||!values.directory)throw Error('Supply a directory for catalog, seal or verify');
    let result;
    if(action==='catalog'&&values.output){await mkdir(dirname(resolve(values.output)),{recursive:true});result=await catalogEvidence(values.directory,values.output);}
    else if(action==='seal'&&values.manifest)result=await sealEvidence(values.directory,values.manifest);
    else if(action==='verify'&&values.manifest)result=await verifyEvidence(values.directory,values.manifest,values['expected-sha256']);
    else throw Error('Use catalog --output, seal --manifest, or verify --manifest --expected-sha256');
    console.log(JSON.stringify(result));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
