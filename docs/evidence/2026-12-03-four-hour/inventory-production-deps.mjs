// Record the installed public dependency graph without loading application configuration.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {parseArgs,promisify} from 'node:util';
const {values:v}=parseArgs({options:{package:{type:'string'},builder:{type:'string'},npm:{type:'string'},output:{type:'string'},audit:{type:'boolean'}}});
if(!v.package||!v.npm||!v.output)throw Error('Supply the clean package directory, pinned npm and a new output');
const dir=resolve(v.package),out=resolve(v.output),cli=promisify(execFile);
await mkdir(out,{recursive:false});
const env={PATH:process.env.PATH,npm_config_userconfig:'/dev/null',npm_config_registry:'https://registry.npmjs.org',npm_config_fetch_retries:'0'};
const save=(name,data)=>writeFile(join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const cmd=async(args,allowed=[],cwd=dir)=>{
  try{return JSON.parse((await cli(process.execPath,[v.npm,...args],{cwd,env,timeout:35000,maxBuffer:8e6})).stdout);}
  catch(e){if(allowed.includes(e.code))return JSON.parse(e.stdout);throw e;}
};
const lock=await readFile(join(dir,'package-lock.json')),digest=createHash('sha256').update(lock).digest('hex');
const initial=await cmd(['sbom','--sbom-format=cyclonedx','--omit=dev','--package-lock-only','--offline']);
const full=await cmd(['sbom','--sbom-format=cyclonedx','--offline'],[],resolve(v.builder));
assert.deepEqual(await readFile(join(v.builder,'package-lock.json')),lock);
const physical=(await cli(process.execPath,[v.npm,'ls','--all','--omit=dev','--parseable'],{cwd:dir,env})).stdout.trim().split('\n').filter(p=>resolve(p)!==dir);
const installed=new Set();
for(const path of physical){const p=JSON.parse(await readFile(join(path,'package.json'),'utf8'));installed.add(p.name+'@'+p.version);}
const key=c=>(c.group?c.group+'/':'')+c.name+'@'+c.version;
const components=full.components.filter(c=>installed.has(key(c)));
assert.deepEqual(new Set(components.map(key)),installed);
const root=full.metadata.component['bom-ref'],refs=new Set([root,...components.map(c=>c['bom-ref'])]);
const manifest=JSON.parse(await readFile(join(dir,'package.json'),'utf8')),direct=new Set(Object.keys({...manifest.dependencies,...manifest.optionalDependencies}));
const directRefs=new Set(components.filter(c=>direct.has(c.name)).map(c=>c['bom-ref']));
const dependencies=full.dependencies.filter(d=>refs.has(d.ref)).map(d=>({...d,dependsOn:d.dependsOn.filter(ref=>refs.has(ref)&&(d.ref!==root||directRefs.has(ref)))}));
const bom={...full,components,dependencies};
const initialKeys=new Set(initial.components.map(key));
await save('lock-only-discrepancies.json',{lockOnlyCount:initialKeys.size,installedCount:installed.size,missingFromLockOnly:[...installed].filter(k=>!initialKeys.has(k)).sort()});
assert.equal(bom.bomFormat,'CycloneDX');assert.ok(bom.components.length>1);
assert.ok(!bom.components.some(c=>c.name==='embedded-postgres'));
await save('cyclonedx.json',bom);
const summary={node:process.version,lockSha256:digest,installedPackageLocations:physical.length,lockOnlyComponentCount:initialKeys.size,format:bom.specVersion,components:bom.components.length,graphEntries:bom.dependencies.length,
      scope:'Installed non-development npm graph in the isolated macOS runtime directory. Platform-native optional dependencies and the Linux image can differ.'};
if(v.audit){
  const audit=await cmd(['audit','--omit=dev','--registry=https://registry.npmjs.org','--json'],[1]);
  assert.ok(audit.metadata?.vulnerabilities,'npm audit did not return advisory metadata');
  const affected=Object.entries(audit.vulnerabilities??{}).map(([name,a])=>({name,severity:a.severity,direct:a.isDirect,range:a.range,
    advisoryIds:a.via.filter(x=>typeof x==='object').map(x=>x.source),fixAvailable:a.fixAvailable}));
  summary.advisorySnapshot={observedAt:new Date().toISOString(),registry:'https://registry.npmjs.org',counts:audit.metadata.vulnerabilities,affected};
}
await save('summary.json',summary);console.log(JSON.stringify(summary));
