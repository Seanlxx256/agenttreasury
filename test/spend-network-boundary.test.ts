import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../src/app.js';
import {gatewayNetworkConfig,type GatewayNetworkName} from '../src/gateway-x402.js';
import {manageWorkItemOperator} from '../src/work-item-operator-cli.js';
import {seedGateway} from '../src/seed.js';
import {operatorTestDatabase} from './operator-test-database.js';

test('testnet and mainnet-tagged fixtures never share totals, approvals or cursors; contradictory refunds remain inspectable',async t=>{
  const db=await operatorTestDatabase(),pool=db.pool,app=buildApp(pool,false,undefined,randomUUID(),false,randomUUID());
  t.after(async()=>{await app.close();await db.close();});
  const base='/finance/operations/supplier-billing',payer='0x'+'1'.repeat(40),recipient='0x'+'2'.repeat(40);
  const hex=()=>'0x'+randomBytes(32).toString('hex');
  for(const org of ['cash-north','cash-south'])await manageWorkItemOperator(pool,['create-org',org]);
  const north=await manageWorkItemOperator(pool,['create','network-fin','finance','read,open,accept,collect-evidence','cash-north']);
  const south=await manageWorkItemOperator(pool,['create','network-foreign','finance','read,open,accept','cash-south']);
  const api=async(path:string,token:string|null,body?:object,expected=200)=>{
    const r=await app.inject({url:base+path,method:body?'POST':'GET',headers:{authorization:'Bearer '+token},payload:body});
    assert.equal(r.statusCode,expected,r.body.slice(0,300));return r.json();
  };
  async function seed(net:GatewayNetworkName,n:number,amount:number,org='cash-north'){
    const merchant=await seedGateway(pool,{origin:'https://stored.invalid',payer,recipient,network:net,organizationId:org});
    const requests:string[]=[];
    for(let i=0;i<n;i++){
      const id=randomUUID();requests.push(id);
      await pool.query(`INSERT INTO gateway_demo_purchases(request_id,endpoint,nonce,payer,recipient,network,amount_units,task_id,budget_day,budget_status,merchant_id,authorized_at)
        VALUES($1,'https://stored.invalid/service',$2,$3,$4,$5,$6,$7,'2025-01-09','spent',$8,'2025-01-09T12:00Z')`,[id,hex(),payer,recipient,net,amount,merchant.taskId,merchant.merchantId]);
      await pool.query("INSERT INTO gateway_payment_journal(request_id,transfer_id,batch_hash,amount,posted_at) VALUES($1,$2,$3,$4,'2025-01-09T12:01Z')",[id,randomUUID(),hex(),amount]);
    }
    return {...merchant,requests};
  }
  const testnet=await seed('arcTestnet',27,1000),arc=await seed('arc',2,7000),other=await seed('arcTestnet',1,3000,'cash-south');
  for(const [request,network] of [[testnet.requests[0],gatewayNetworkConfig('arc').network],[testnet.requests[1],gatewayNetworkConfig('arcTestnet').network],
    [arc.requests[0],'arc'],[other.requests[0],'unknown-network']]){
    await pool.query(`INSERT INTO gateway_payment_refunds(request_id,network,transaction_hash,log_index,block_number,block_hash,reason,posted_at)
      VALUES($1,$2,$3,0,900,$4,'Synthetic refund','2025-01-10T12:00Z')`,[request,network,hex(),hex()]);
  }
  const report=async(s:typeof testnet,version:string)=>{
    const path='/merchants/'+s.merchantId;
    await api(path+'/terms',north,{version,basis:'execution',unitPrice:'1000',effectiveFrom:'2025-01-01T00:00:00Z',clause:'Pay per execution.'},201);
    return api(path+'/statements',north,{reference:'month-'+version,version,start:'2025-01-01T00:00:00Z',end:'2025-02-01T00:00:00Z',
      lines:[{requestId:s.requests[0],lineId:'l1',amount:'1000',units:1}]},201);
  };
  const tt=await report(testnet,'test'),aa=await report(arc,'archive');
  assert.equal(tt.review.report.totals.refundsPosted,'1000');assert.equal(aa.review.report.totals.refundsPosted,'7000');
  const conflict=tt.review.report.items.find((i:{requestId:string})=>i.requestId===testnet.requests[0]).purchase;
  assert.deepEqual([conflict.refunded,conflict.refundHash,conflict.refundNetworkConflict.observed],[null,null,gatewayNetworkConfig('arc').network]);
  const dates='?from=2025-01-01&until=2025-02-01';
  const regular=await api('/spending'+dates,north),historical=await api('/spending'+dates+'&network=arc',north);
  assert.equal(regular.network,'arcTestnet');assert.equal(regular.totals.posted,'27000');assert.equal(regular.totals.netPosted,'26000');
  assert.equal(regular.refundNetworkConflicts.count,1);assert.equal(regular.refundNetworkConflicts.latest[0].requestId,testnet.requests[0]);
  assert.equal(historical.totals.posted,'14000');assert.equal(historical.totals.netPosted,'7000');assert.equal(historical.refundNetworkConflicts.count,0);
  assert.deepEqual(regular.bills.map((b:{id:string})=>b.id),[tt.id]);assert.deepEqual(historical.bills.map((b:{id:string})=>b.id),[aa.id]);
  const activity=await api('/spending/activity'+dates,north);assert.equal(activity.items.length,25);assert.ok(activity.nextCursor);
  await api('/spending/activity'+dates+'&network=arc&cursor='+activity.nextCursor,north,undefined,400);
  const all=await api('/spending/activity'+dates+'&network=arc',north);assert.equal(all.items.length,3);assert.ok(all.items.every((i:{network:string})=>i.network==='arc'));
  const preview=await api('/merchants/'+arc.merchantId+'/policy-preview',north,{from:'2025-01-01',until:'2025-02-01',dailyCap:'1000',network:'arc'});
  assert.equal(preview.attempted,2);assert.equal(preview.blocked,2);
  assert.equal((await api('/merchants/'+arc.merchantId+'/policy-preview',north,{from:'2025-01-01',until:'2025-02-01',dailyCap:'1000'})).attempted,0);
  assert.equal((await api('/spending'+dates,south)).refundNetworkConflicts.latest[0].requestId,other.requests[0]);
  await api('/spending'+dates+'&network=everything',north,undefined,400);
});
