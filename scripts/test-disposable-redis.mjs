// Opt-in cache integration on a private, short-lived Redis process. Only this process and its own directory are cleaned.
import {spawn,execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {parseArgs,promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from 'redis';

const {values}=parseArgs({options:{'server-binary':{type:'string'}}});
if(!values['server-binary'])throw new Error('Supply --server-binary /path/to/redis-server after compiling the project.');
const binary=resolve(values['server-binary']),execute=promisify(execFile);
const version=await execute(binary,['--version']);console.log(version.stdout.trim());
const probe=createServer();await new Promise((yes,no)=>{probe.once('error',no);probe.listen(0,'127.0.0.1',yes);});
const port=probe.address().port;await new Promise(r=>probe.close(r));
const dir=await mkdtemp(join(tmpdir(),'agenttreasury-private-redis-')),secret=randomBytes(32).toString('hex');
const config=join(dir,'redis.conf'),url='redis://:'+secret+'@127.0.0.1:'+port;
let server,inspector,closed;
try{
  await writeFile(config,['bind 127.0.0.1','port '+port,'protected-mode yes','daemonize no','save ""','appendonly no','requirepass '+secret].join('\n')+'\n',{flag:'wx',mode:0o600});
  server=spawn(binary,[config],{cwd:dir,stdio:'ignore'});
  closed=new Promise(resolve=>{server.once('exit',(code,signal)=>resolve({code,signal}));server.once('error',e=>resolve({error:e.code}));});
  let ready=false;
  for(let i=0;i<60&&!ready;i++){
    if(server.exitCode!==null)throw new Error('Owned Redis exited before readiness');
    inspector=createClient({url,socket:{connectTimeout:300,reconnectStrategy:false}});inspector.on('error',()=>{});
    try{await inspector.connect();ready=(await inspector.ping())==='PONG';}catch{await delay(50);}
    finally{if(inspector.isOpen)inspector.destroy();}
  }
  if(!ready)throw new Error('Owned Redis unavailable');
  try{const result=await execute(process.execPath,['--test','dist/test/redis-integration.js'],{env:{...process.env,REDIS_TEST_URL:url},timeout:90000,maxBuffer:1024*1024});
    process.stdout.write((result.stdout+result.stderr).replaceAll(secret,'[redacted]'));}
  catch(err){process.stderr.write(String(err.stdout??'').replaceAll(secret,'[redacted]')+String(err.stderr??'').replaceAll(secret,'[redacted]'));process.exitCode=1;}
}finally{
  if(inspector?.isOpen)inspector.destroy();
  if(server&&server.exitCode===null)server.kill('SIGTERM');
  if(closed)await closed;
  await rm(dir,{recursive:true,force:true});console.log('Owned Redis stopped and ephemeral credential removed.');
}
