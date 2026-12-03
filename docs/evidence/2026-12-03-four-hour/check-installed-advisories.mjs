// Registry data lookup on public, installed package names and versions only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {parseArgs} from 'node:util';
const {values:v}=parseArgs({options:{bom:{type:'string'},output:{type:'string'},npm:{type:'string'}}});
if(!v.bom||!v.output||!v.npm)throw Error('Supply installed CycloneDX JSON, npm CLI path and new result path');
const semver=createRequire(v.npm)('semver'),raw=await readFile(v.bom),bom=JSON.parse(raw),inventory={};
for(const c of bom.components){
  const name=c.group?c.group+'/'+c.name:c.name;
  assert.match(name,/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/);
  assert.ok(semver.valid(c.version));(inventory[name]??=[]).push(c.version);
}
const endpoint='https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
const r=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(inventory),signal:AbortSignal.timeout(18000)});
assert.ok(r.ok,'Registry returned HTTP '+r.status);
const notices=await r.json(),findings=[];
for(const [name,rows] of Object.entries(notices)){
  assert.ok(inventory[name]&&Array.isArray(rows));
  for(const a of rows){
    const versions=inventory[name].filter(version=>semver.satisfies(version,a.vulnerable_versions,{includePrerelease:true}));
    if(versions.length)findings.push({name,versions,severity:a.severity,id:a.id,range:a.vulnerable_versions,title:a.title});
  }
}
const report={registry:endpoint,observedAt:new Date().toISOString(),components:bom.components.length,uniqueNames:Object.keys(inventory).length,
  inventorySha256:createHash('sha256').update(raw).digest('hex'),findings,
  scope:'Known registry advisories matched to installed public npm versions at query time. Application behavior, deployment and unpublished issues require other evidence.'};
await writeFile(v.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({components:report.components,findings:findings.length}));
