import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {Pool} from 'pg';
import {buildApp} from '../dist/src/app.js';
import {investigationModelIdentity} from '../dist/src/payment-investigation-model.js';
import {provisionPilotRuntime,runtimeUsers} from '../dist/src/provision-pilot-runtime.js';
import {operatorTestDatabase} from '../dist/test/operator-test-database.js';
import {probePilotModel} from './compose-model-probe.mjs';

const {values}=parseArgs({options:{model:{type:'string'},output:{type:'string'},fixture:{type:'boolean'}}});
assert.ok(values.output&&Boolean(values.fixture)!==Boolean(values.model),'Choose --model INSTALLED_NAME or --fixture and supply --output NEW_DIRECTORY');
const modelName=values.fixture?'ci-pilot-fixture':values.model;
const dir=resolve(values.output);await mkdir(dir,{recursive:false});
const save=(name,body)=>writeFile(join(dir,name+'.json'),JSON.stringify(body,null,2)+'\n',{flag:'wx'});
const url='http://127.0.0.1:11434';
async function startModel(invalid=false){
  const socket=createServer();
  await new Promise((ok,no)=>socket.once('error',no).listen(11434,'127.0.0.1',ok));
  await new Promise(ok=>socket.close(ok));
  const child=spawn(values.fixture?process.execPath:'ollama',values.fixture?['.github/model-fixture.mjs']:['serve'],{env:{...process.env,OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_NO_CLOUD:'1',PILOT_FIXTURE_REPLY:invalid?'invalid':'ok'},stdio:'ignore'});
  const exited=new Promise((ok,no)=>{child.once('exit',ok);child.once('error',no);});
  async function stop(){
    if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
    await Promise.race([exited,delay(12000,null,{ref:false}).then(()=>{throw new Error('Run-owned model process did not stop');})]);
  }
  try{
    for(let i=0;i<60;i++){
      if(child.exitCode!==null||child.signalCode!==null)throw new Error('Model process exited before readiness');
      const version=await fetch(url+'/api/version',{signal:AbortSignal.timeout(400)}).then(r=>r.ok).catch(()=>false);
      if(version)return {stop,identity:values.fixture?{name:modelName,type:'transport fixture',weightsLoaded:false}:await investigationModelIdentity(modelName)};
      await delay(175);
    }
    throw new Error('Local model endpoint did not become ready');
  }catch(error){await stop();throw error;}
}
const secret=()=>randomBytes(32).toString('hex');
let app,db,runtime,model;
try{
  model=await startModel();const initial=model.identity;
  db=await operatorTestDatabase();
  const passwords={api:secret(),gateway:secret(),balance:secret()};
  await provisionPilotRuntime(db.pool,passwords);
  runtime=new Pool({host:db.pool.options.host,port:db.pool.options.port,database:db.pool.options.database,user:runtimeUsers.api,password:passwords.api});
  process.env.WORK_ITEM_REQUIRE_NAMED_WRITES='true';process.env.SUPPLIER_CONTRACT_MODEL=modelName;
  app=buildApp(runtime,false,undefined,secret(),false,secret());
  const origin=await app.listen({host:'127.0.0.1',port:0});
  await save('ready',await probePilotModel(db.pool,origin,'ready'));
  await model.stop();model=undefined;
  await assert.rejects(fetch(url+'/api/version',{signal:AbortSignal.timeout(1200)}));
  await save('outage',await probePilotModel(db.pool,origin,'outage'));
  model=await startModel();assert.deepEqual(model.identity,initial);
  await save('recovered',await probePilotModel(db.pool,origin,'recovered'));
  if(values.fixture){await model.stop();model=undefined;model=await startModel(true);await save('invalid',await probePilotModel(db.pool,origin,'invalid'));}
  await save('result',{passed:true,mode:values.fixture?'native Compose transport fixture':'native cold stop and restart',runtime:process.version,model:initial,humanParticipants:0,realFunds:false,
    persistedInvestigations:(await db.pool.query('SELECT status,count(*)::int AS count FROM operator_advisory_runs GROUP BY status ORDER BY status')).rows});
  console.log('Verified available, process stopped and restored on the same API and database.');
}finally{await app?.close();await runtime?.end();await db?.close();await model?.stop();}
