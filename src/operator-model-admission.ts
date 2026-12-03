import { randomUUID } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.js';
import { PaymentError } from './payments.js';
import { authorizeWorkItemWrite, type WorkItemActor } from './work-item-access.js';

export function responseSignal(reply:FastifyReply) {
  const controller=new AbortController();
  const close=()=>{if (!reply.raw.writableEnded) controller.abort();};
  reply.raw.once('close',close);
  return {signal:controller.signal,dispose:()=>reply.raw.off('close',close)};
}
export async function reserveModelAdmission(client:PoolClient,actor:WorkItemActor,purpose:string) {
  const id=randomUUID();
    await client.query('SELECT pg_advisory_xact_lock(745314)');
    const {rows:[limits]}=await client.query(`SELECT
      count(*) FILTER (WHERE finished_at IS NULL AND expires_at>clock_timestamp())::int AS active,
      count(*) FILTER (WHERE organization_id=$1 AND started_at>clock_timestamp()-interval '1 minute')::int AS recent,
      bool_or(organization_id=$1 AND purpose=$2 AND finished_at IS NULL AND expires_at>clock_timestamp()) AS duplicate
      FROM operator_model_admissions WHERE started_at>clock_timestamp()-interval '2 minutes'`,[actor.organizationId,purpose]);
    if (limits.duplicate) throw new PaymentError(409,'MODEL_ATTEMPT_IN_PROGRESS');
    if (limits.active>=2 || limits.recent>=8) throw new PaymentError(429,'MODEL_ADMISSION_LIMIT');
    await client.query(`INSERT INTO operator_model_admissions(id,organization_id,purpose,operator_id,expires_at)
      VALUES($1,$2,$3,$4,clock_timestamp()+interval '75 seconds')`,[id,actor.organizationId,purpose,actor.operatorId]);
  return id;
}

export async function runReservedModel<T>(pool:Pool,id:string,caller:AbortSignal|undefined,run:(signal:AbortSignal)=>Promise<T>) {
  const budget=AbortSignal.timeout(60_000);
  const signal=caller?AbortSignal.any([budget,caller]):budget;
  let forced=false,timer:ReturnType<typeof setTimeout>|undefined;
  let stop!:()=>void;
  const timeout=new Promise<never>((_,reject)=>{
    stop=()=>{timer=setTimeout(()=>{
      forced=true;
      reject(new PaymentError(caller?.aborted?409:503,caller?.aborted?'MODEL_REQUEST_CANCELLED':'MODEL_DEADLINE_EXCEEDED'));
    },1000);};
    signal.addEventListener('abort',stop,{once:true});
    if(signal.aborted)stop();
  });
  try {return await Promise.race([run(signal),timeout]);}
  finally {
    clearTimeout(timer);signal.removeEventListener('abort',stop);
    // An uncooperative adapter may still consume external capacity. Its original slot expires naturally.
    if(!forced)await pool.query('UPDATE operator_model_admissions SET finished_at=clock_timestamp() WHERE id=$1 AND finished_at IS NULL',[id]);
  }
}

export async function withModelAdmission<T>(pool:Pool,actor:WorkItemActor,purpose:string,caller:AbortSignal|undefined,
  run:(signal:AbortSignal)=>Promise<T>) {
  const id=await transaction(pool,async client=>{
    await authorizeWorkItemWrite(client,actor,'open');
    return reserveModelAdmission(client,actor,purpose);
  });
  return runReservedModel(pool,id,caller,run);
}
