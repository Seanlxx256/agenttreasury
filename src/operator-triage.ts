import type {Pool} from 'pg';
import {transaction} from './db.js';
import {PaymentError} from './payments.js';
import {evidenceDigest} from './gateway-balance-evidence.js';
import {authorizeWorkItemWrite,platformFinance,requireWorkItemPermission,type WorkItemActor} from './work-item-access.js';

export const priorities=['urgent','high','normal','low'] as const;
export type CaseKind='payment'|'supplier';
type Routing={expectedVersion:number;assigneeId:string|null;priority:typeof priorities[number];dueAt:string;note:string};
const events={payment:['gateway_investigation_work_item_events','work_item_id'],supplier:['supplier_fee_case_events','case_id']} as const;
const tables={payment:'gateway_investigation_work_items',supplier:'supplier_fee_cases'} as const;

export async function routeOperatorCase(pool:Pool,actor:WorkItemActor,kind:CaseKind,id:string,input:Routing) {
  const note=input.note.trim(),dueAt=new Date(input.dueAt).toISOString();
  if(!actor.operatorId)throw new PaymentError(403,'PERSONAL_ROUTING_IDENTITY_REQUIRED');
  if(!note)throw new PaymentError(422,'ROUTING_NOTE_REQUIRED');
  return transaction(pool,async c=>{
    await authorizeWorkItemWrite(c,actor,'assign');
    const payment=kind==='payment',table=tables[kind],[journal,parent]=events[kind];
    const {rows:[row]}=await c.query(`SELECT version,status,${payment?'owner':"'finance'::text"} AS owner FROM ${table}
      WHERE id=$1 AND organization_id=$2 ${payment?"AND incident<>'balance-discrepancy'":''} FOR UPDATE`,[id,actor.organizationId]);
    if(!row)throw new PaymentError(404,'TRIAGE_CASE_NOT_FOUND');
    if(row.owner==='finance'&&actor.role!=='finance')throw new PaymentError(403,'FINANCE_REQUIRED');
    const {rows:[prior]}=await c.query(`SELECT version,action,operator_id,note,routing FROM ${journal} WHERE ${parent}=$1 AND version=$2`,[id,input.expectedVersion+1]);
    if(prior?.action==='routed'&&prior.operator_id===actor.operatorId&&prior.note===note&&prior.routing.assigneeId===input.assigneeId&&
      prior.routing.priority===input.priority&&new Date(prior.routing.dueAt).toISOString()===dueAt)return {id,version:prior.version,created:false};
    if(row.version!==input.expectedVersion||['reviewed','resolved'].includes(row.status))throw new PaymentError(409,'CASE_ROUTING_VERSION_CONFLICT');
    if(input.assigneeId){
      const eligible=await c.query(`SELECT 1 FROM work_item_operators WHERE operator_id=$1 AND organization_id=$2 AND role=$3
        AND revoked_at IS NULL AND permissions && ARRAY['follow-up','accept'] FOR SHARE`,[input.assigneeId,actor.organizationId,row.owner]);
      if(!eligible.rowCount)throw new PaymentError(422,'INELIGIBLE_CASE_ASSIGNEE');
    }
    const version=row.version+1;
    await c.query(`UPDATE ${table} SET version=$2,assignee_id=$3,priority=$4,review_due_at=$5 ${payment?',updated_at=clock_timestamp()':''} WHERE id=$1`,
      [id,version,input.assigneeId,input.priority,dueAt]);
    if(payment)await c.query(`INSERT INTO gateway_investigation_work_item_events(work_item_id,version,actor,action,owner,status,note,operator_id)
      VALUES($1,$2,$3,'routed',$4,$5,$6,$7)`,[id,version,actor.role,row.owner,row.status,note,actor.operatorId]);
    else await c.query(`INSERT INTO supplier_fee_case_events(case_id,version,action,note,actor_role,operator_id,review_id)
      SELECT $1,$2,'routed',$3,$4,$5,review_id FROM supplier_fee_case_events WHERE case_id=$1 ORDER BY version DESC LIMIT 1`,
      [id,version,note,actor.role,actor.operatorId]);
    return {id,version,created:true};
  });
}

type Queue='team'|'mine'|'needs-owner';
type Pointer={scope:string;rank:number;due:string;kind:CaseKind;id:string};
function parsePointer(token:string|undefined,scope:string):Pointer|null{
  if(!token)return null;
  try {
    const p=JSON.parse(Buffer.from(token,'base64url').toString('utf8')) as Pointer;
    if(p.scope===scope&&Number.isInteger(p.rank)&&p.rank>=0&&p.rank<4&&['payment','supplier'].includes(p.kind)&&/^[1-9][0-9]{0,17}$/.test(p.id)&&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(p.due)&&new Date(p.due).toISOString()===p.due.slice(0,23)+'Z')return p;
  }catch{/* Invalid cursor, including date and JSON parse errors. */}
  throw new PaymentError(400,'INVALID_TRIAGE_CURSOR');
}
export async function triageQueue(pool:Pool,actor:WorkItemActor,queue:Queue,cursor?:string){
  requireWorkItemPermission(actor,'read');
  if(queue==='mine'&&!actor.operatorId)throw new PaymentError(403,'PERSONAL_ROUTING_IDENTITY_REQUIRED');
  const scope=evidenceDigest([actor.organizationId,actor.operatorId,actor.role,queue]),p=parsePointer(cursor,scope);
  const {rows}=await pool.query(`WITH cases AS (
    SELECT 'payment' AS kind,w.id,w.version,w.priority,w.review_due_at,w.assignee_id,w.owner,w.status,w.incident AS subject,r.request_id
      FROM gateway_investigation_work_items w JOIN gateway_investigation_runs r ON r.id=w.run_id
      WHERE w.organization_id=$1 AND w.status<>'reviewed' AND (w.incident<>'balance-discrepancy' OR $2)
    UNION ALL SELECT 'supplier',c.id,c.version,c.priority,c.review_due_at,c.assignee_id,'finance',c.status,s.reference,c.request_id
      FROM supplier_fee_cases c JOIN supplier_statements s ON s.id=c.statement_id WHERE c.organization_id=$1 AND c.status='open'),
    eligible AS (SELECT cases.*,CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END AS rank,
      o.operator_id IS NULL AS needs_owner FROM cases LEFT JOIN work_item_operators o ON o.operator_id=assignee_id AND o.organization_id=$1
        AND o.role=cases.owner AND o.revoked_at IS NULL AND o.permissions && ARRAY['follow-up','accept'])
    SELECT kind,id::text,version,priority,rank,owner,status,subject,request_id AS "requestId",assignee_id AS "assigneeId",needs_owner AS "needsOwner",
      to_char(review_due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "dueAt",review_due_at<clock_timestamp() AS overdue
      FROM eligible WHERE ($3='team' OR ($3='mine' AND assignee_id=$4 AND NOT needs_owner) OR ($3='needs-owner' AND needs_owner))
        AND ($5::int IS NULL OR (rank,review_due_at,kind,eligible.id)>($5,$6::timestamptz,$7::text,$8::bigint))
      ORDER BY rank,review_due_at,kind,eligible.id LIMIT 51`,[actor.organizationId,platformFinance(actor),queue,actor.operatorId,p?.rank??null,p?.due??null,p?.kind??null,p?.id??null]);
  const items=rows.slice(0,50),last=items.at(-1);
  const nextCursor=rows.length>50?Buffer.from(JSON.stringify({scope,rank:last.rank,due:last.dueAt,kind:last.kind,id:last.id})).toString('base64url'):null;
  return {items:items.map(({rank,...item})=>item),nextCursor,queue};
}
