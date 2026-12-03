// Five public RPC reads, with one bounded historical-block fallback, for an archived Arc testnet batch. No wallet, keys, new signatures or RPC writes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {verifyModernSigningAcceptance} from '../dist/src/verify-gateway-signing-acceptance.js';
import {gatewayNetworkConfig} from '../dist/src/gateway-x402.js';
import {evidenceDigest} from '../dist/src/gateway-balance-evidence.js';

const {values}=parseArgs({options:{archive:{type:'string',default:'docs/evidence/stage-6-modern-signing.json'},output:{type:'string'},endpoint:{type:'string',default:'documented'}}});
if(!values.output||!['documented','installed-sdk'].includes(values.endpoint))throw new Error('Supply --output NEW_FILE [--endpoint documented|installed-sdk]');
const origin=values.endpoint==='documented'?'https://rpc.testnet.arc.io':gatewayNetworkConfig('arcTestnet').rpcUrl;
if(!['https://rpc.testnet.arc.io','https://rpc.testnet.arc.network'].includes(origin))throw new Error('Unknown testnet endpoint');
const archived=JSON.parse(await readFile(values.archive,'utf8')),verified=verifyModernSigningAcceptance(archived);
const batch=archived.batch.snapshot.movements.batches.find(b=>b.hash===verified.batchHash);
assert.ok(batch?.evidence);const proof=batch.evidence;
const out=await open(values.output,'wx'),started=new Date(),steps=[];
const report={status:'started',origin,startedAt:started.toISOString(),source:'https://docs.arc.network/arc/references/connect-to-arc',
  archiveDigest:archived.digest,archivedBatchHash:verified.batchHash,steps};
const read=async(method,params,project)=>{
  assert.ok(['eth_chainId','eth_getBlockByNumber','eth_getTransactionReceipt','eth_getTransactionByHash'].includes(method));
  const t=performance.now(),id=steps.length+1;
  const r=await fetch(origin,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params}),
    redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Public Arc RPC HTTP '+r.status+' for '+method);
  const data=await r.json();
  if(data.error||data.id!==id||data.result===null){
    steps.push({method,params,ms:Math.round(performance.now()-t),unavailable:data.error?.code??'missing result'});
    const error=new Error(method+' unavailable ('+(data.error?.code??'missing result')+')');error.missing=!data.error&&data.id===id&&data.result===null;throw error;
  }
  const projected=project(data.result);
  steps.push({method,params,ms:Math.round(performance.now()-t),value:projected,responseDigest:evidenceDigest(projected)});
  return data.result;
};
const block=b=>({number:b.number,hash:b.hash,timestamp:b.timestamp});
try{
  const chain=await read('eth_chainId',[],v=>v);assert.equal(BigInt(chain),5042002n);
  const head=await read('eth_getBlockByNumber',['finalized',false],block);assert.ok(BigInt(head.number)>=BigInt(proof.blockNumber));
  const historic=await read('eth_getBlockByNumber',['0x'+BigInt(proof.blockNumber).toString(16),false],block);
  assert.equal(historic.hash.toLowerCase(),proof.blockHash);
  const projectReceipt=r=>({status:r.status,blockHash:r.blockHash,blockNumber:r.blockNumber,transactionHash:r.transactionHash,
    logs:r.logs.filter(l=>BigInt(l.logIndex)===BigInt(batch.logIndex)).map(l=>({address:l.address,topics:l.topics,data:l.data,logIndex:l.logIndex,removed:l.removed??false}))});
  const receipt=await read('eth_getTransactionReceipt',[verified.batchHash],projectReceipt);
  assert.equal(receipt.transactionHash.toLowerCase(),verified.batchHash);assert.equal(BigInt(receipt.status),1n);
  assert.equal(receipt.blockHash.toLowerCase(),proof.blockHash);assert.equal(BigInt(receipt.blockNumber),BigInt(proof.blockNumber));
  const [log]=projectReceipt(receipt).logs;
  assert.ok(log&&!log.removed);assert.equal(log.address.toLowerCase(),proof.address);
  assert.deepEqual(log.topics.map(x=>x.toLowerCase()),proof.topics);assert.equal(log.data.toLowerCase(),proof.data);
  const projectTx=r=>({hash:r.hash,to:r.to,blockHash:r.blockHash,inputBytes:(r.input.length-2)/2,
    inputSha256:createHash('sha256').update(Buffer.from(r.input.slice(2),'hex')).digest('hex')});
  let tx;
  try{tx=await read('eth_getTransactionByHash',[verified.batchHash],projectTx);}
  catch(error){
    if(!error.missing)throw error;
    const find=b=>b.transactions.find(t=>typeof t==='object'&&t.hash?.toLowerCase()===verified.batchHash);
    const full=await read('eth_getBlockByNumber',['0x'+BigInt(proof.blockNumber).toString(16),true],
      b=>({number:b.number,hash:b.hash,matchedTransaction:find(b)?projectTx(find(b)):null}));
    assert.equal(full.hash.toLowerCase(),proof.blockHash);tx=find(full);
    if(!tx)throw new Error('Historical receipt and event matched, but no original transaction input was returned by either read path');
  }
  assert.equal(tx.hash.toLowerCase(),verified.batchHash);assert.equal(tx.blockHash.toLowerCase(),proof.blockHash);
  assert.equal(tx.input.toLowerCase(),proof.transactionInput.toLowerCase());
  report.directToEventContract=tx.to?.toLowerCase()===proof.address;
  Object.assign(report,{status:'verified',finalizedHeight:String(BigInt(head.number)),batchHeight:proof.blockNumber,
    walletDelta:archived.batch.batchValidation[0].walletDelta,scope:'Public testnet batch, finalized block, event and original calldata match archived evidence. Per-authorization inclusion, seller entitlement and delivery are outside the RPC evidence.'});
}catch(error){report.status='failed';report.error={message:error.message,cause:error.cause?.code??error.cause?.message??null};process.exitCode=1;}
finally{report.completedAt=new Date().toISOString();await out.writeFile(JSON.stringify(report,null,2)+'\n');await out.close();console.log(JSON.stringify({status:report.status,steps:steps.length,error:report.error}));}
