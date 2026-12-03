import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {transaction} from '../src/db.js';
import {lockGatewayGrant} from '../src/gateway-budget.js';
import {gatewayNetworkConfig,gatewayTracePrice} from '../src/gateway-x402.js';
import {discoverCircle,normalizeDiscovery} from '../src/procurement-discovery.js';
import {seedGateway} from '../src/seed.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {operatorTestDatabase} from './operator-test-database.js';

const origin='https://provider.example',payer='0x'+'3'.repeat(40),recipient='0x'+'4'.repeat(40),net=gatewayNetworkConfig('arcTestnet');
const listing={resource:origin+'/trace/{requestId}',type:'http',x402Version:2,lastUpdated:'2025-05-01T00:00Z',
  accepts:[{network:net.network,scheme:'exact',amount:gatewayTracePrice,payTo:recipient,asset:net.usdc}],
  metadata:{supportsCircleGateway:true,method:'POST',description:'Supply transaction trace data.',provider:{name:'Fixture provider',category:'INFRASTRUCTURE'}}};
const page={x402Version:2,pagination:{offset:0,total:1,limit:10},items:[listing]};

test('discovery calls only the official public endpoint and reports supported offers and pagination explicitly',async()=>{
  const urls:string[]=[];
  const data=await discoverCircle('trace',0,async(url,init)=>{
    urls.push(String(url));assert.equal(new URL(String(url)).origin,'https://api.circle.com');assert.equal(init?.redirect,'error');
    assert.equal(new Headers(init?.headers).has('authorization'),false);
    return Response.json({...page,pagination:{offset:0,total:24,limit:10}});
  });
  assert.equal(urls.length,1);assert.equal(data.nextOffset,1);assert.equal(data.offers[0]!.listing.resource,listing.resource);
  const mixed=normalizeDiscovery({...page,pagination:{offset:0,limit:10,total:3},items:[listing,{...listing,resource:'https://user:password@provider.example/trace'},
    {...listing,accepts:[{...listing.accepts[0],amount:'1e3'}]}]});
  assert.equal(mixed.offers.length,1);assert.equal(mixed.skipped,2);assert.doesNotMatch(JSON.stringify(mixed),/password/);
  await assert.rejects(discoverCircle('trace',10,async()=>Response.json(page)),{code:'INVALID_CIRCLE_DIRECTORY_RESPONSE'});
});

test('procurement approvals narrow an existing testnet grant, require two people and fail closed after revocation',{timeout:60_000},async t=>{
  const db=await operatorTestDatabase(),{pool}=db,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const account=async(name:string)=>{
    await manageWorkItemOperator(pool,['create-org',name]);const roles=[];
    for(const [id,role] of [['buyer','operations'],['one','finance'],['two','finance']])roles.push((await manageWorkItemOperator(pool,
      ['create',name+'-'+id,role!,'read,open,accept',name]))!);
    return {roles,...await seedGateway(pool,{origin,payer,recipient,organizationId:name})};
  };
  const a=await account('enterprise-a'),b=await account('enterprise-b');
  const base='/finance/operations/procurement';
  async function api(path:string,token:string,payload:object|undefined,expected:number){
    const r=await app.inject({method:payload?'POST':'GET',url:base+path,headers:{authorization:'Bearer '+token},payload});
    assert.equal(r.statusCode,expected,r.body.slice(0,360));return r.json();
  }
  const owner=a.roles[1]!,reviewer=a.roles[2]!,outsider=b.roles[2]!;
  const snapshot=await api('/fixture-pages',owner,{query:'trace',offset:0,page},201);
  assert.equal(snapshot.source,'test-fixture');
  const proposal={offerHash:snapshot.snapshot.offers[0].hash,deliveryTerms:'Complete transaction trace under original request ID.',reason:'Investigate delivery failures.'};
  const create='/pages/'+snapshot.id+'/applications';
  await api(create,outsider,proposal,404);const submitted=await api(create,owner,proposal,201);await api(create,owner,proposal,200);
  const record='/applications/'+submitted.id,proceed={decision:'approved',expectedVersion:0,reason:'Reviewed price and deliverable.',
    validUntil:new Date(Date.now()+86400000).toISOString()};
  await api(record,outsider,undefined,404);await api(record+'/decisions',owner,proceed,403);await api(record+'/decisions',a.roles[0]!,proceed,403);
  await api(record+'/task-bindings',reviewer,{taskId:a.taskId},409);
  await api(record+'/decisions',reviewer,proceed,201);await api(record+'/decisions',reviewer,proceed,200);
  await api(record+'/task-bindings',reviewer,{taskId:b.taskId},404);
  const attached=await api(record+'/task-bindings',reviewer,{taskId:a.taskId},200);assert.equal(attached.changed,true);
  assert.equal((await api(record+'/task-bindings',reviewer,{taskId:a.taskId},200)).changed,false);
  const requestId=randomUUID(),terms={requestId,endpoint:origin+'/trace/'+requestId,network:'arcTestnet' as const,payer,recipient};
  const gate=(account:typeof a)=>transaction(pool,c=>lockGatewayGrant(c,{taskId:account.taskId,agentToken:account.token},terms));
  assert.equal((await gate(a)).merchantId,a.merchantId);
  await api(record+'/decisions',reviewer,{decision:'revoked',expectedVersion:1,reason:'Supplier terms changed.'},201);
  await assert.rejects(gate(a),{code:'PROCUREMENT_GRANT_INACTIVE'});
  assert.equal((await gate(b)).merchantId,b.merchantId);
  assert.equal((await api(record,reviewer,undefined,200)).history.length,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM gateway_demo_purchases')).rows[0].n,0);
});
