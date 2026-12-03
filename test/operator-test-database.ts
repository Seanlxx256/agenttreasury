import { randomUUID } from 'node:crypto';
import { cp,mkdtemp,rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { migrate } from '../src/migrate.js';

// Each invocation owns its database, loopback port and deletion target.
export async function operatorTestDatabase() {
  const probe=createServer();
  await new Promise<void>((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
  const address=probe.address();
  if(!address || typeof address==='string') throw new Error('Could not allocate a local port');
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const directory=await mkdtemp(join(tmpdir(),'agenttreasury-operator-test-')),password=randomUUID();
  const options={databaseDir:join(directory,'db'),port:address.port,password,persistent:true,
    postgresFlags:['-h','127.0.0.1','-k',directory],onLog:()=>{},onError:()=>{}};
  const pg=new EmbeddedPostgres(options);
  const config={host:'127.0.0.1',port:address.port,user:'postgres',password,database:'postgres'};
  const pool=new Pool(config);
  let started=false,ended=false;
  const stopOriginal=async()=>{if(!ended){await pool.end();ended=true;}if(started){await pg.stop();started=false;}};
  const close=async()=>{try{await stopOriginal();}finally{await rm(directory,{recursive:true,force:true});}};
  async function coldRestore<T>(verify:(restored:Pool)=>Promise<T>) {
    await stopOriginal();
    const copy=join(directory,'restored');await cp(options.databaseDir,copy,{recursive:true,errorOnExist:true,force:false});
    const instance=new EmbeddedPostgres({...options,databaseDir:copy}),restored=new Pool(config);
    let running=false;
    try{await instance.start();running=true;return await verify(restored);}
    finally{await restored.end();if(running)await instance.stop();}
  }
  try {await pg.initialise();await pg.start();started=true;await migrate(pool);return {pool,close,coldRestore};}
  catch(error){await close();throw error;}
}
