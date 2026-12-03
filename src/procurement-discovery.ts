import {evidenceDigest} from './gateway-balance-evidence.js';
import {PaymentError} from './payments.js';

type Json=Record<string,unknown>;
const object=(v:unknown):Json=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Json:{};
const string=(v:unknown,n:number)=>typeof v==='string'?v.slice(0,n):'';
export type DiscoveryOffer={resource:string;provider:string;description:string;category:string;method:string;supportsGateway:boolean;
  network:string;asset:string;scheme:string;price:string;payTo:string;lastUpdated:string|null};
export function normalizeDiscovery(value:unknown) {
  const page=object(value),pagination=object(page.pagination);
  if(page.x402Version!==2||!Array.isArray(page.items)||page.items.length>200||!Number.isSafeInteger(pagination.offset)||Number(pagination.offset)<0||
    !Number.isSafeInteger(pagination.total)||Number(pagination.total)<0||!Number.isSafeInteger(pagination.limit)||Number(pagination.limit)<1||
    Number(pagination.limit)>200||page.items.length>Number(pagination.limit)) throw new PaymentError(422,'INVALID_DISCOVERY_PAGE');
  const offers:{hash:string;listing:DiscoveryOffer}[]=[],seen=new Set<string>();
  let skipped=0;
  for(const item of page.items){
    const listing=object(item),metadata=object(listing.metadata),provider=object(metadata.provider);
    if(listing.type!=='http'||listing.x402Version!==2||typeof listing.resource!=='string'||listing.resource.length>600||
      !Array.isArray(listing.accepts)||listing.accepts.length>25){skipped++;continue;}
    let url:URL;
    try {url=new URL(listing.resource);}catch{skipped++;continue;}
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash){skipped++;continue;}
    const resource=url.href.replace(/%7BrequestId%7D/ig,'{requestId}');
    for(const item of listing.accepts) {
      const a=object(item);
      if(typeof a.network!=='string'||!/^eip155:[1-9][0-9]{0,18}$/.test(a.network)||typeof a.amount!=='string'||!/^[1-9][0-9]{0,27}$/.test(a.amount)||
        typeof a.asset!=='string'||!/^0x[0-9a-f]{40}$/i.test(a.asset)||typeof a.payTo!=='string'||!/^0x[0-9a-f]{40}$/i.test(a.payTo)||a.scheme!=='exact'){skipped++;continue;}
      const offer:DiscoveryOffer={resource,provider:string(provider.name,120),description:string(metadata.description ?? provider.description,500),
        category:string(provider.category,64),method:string(metadata.method,10).toUpperCase(),supportsGateway:metadata.supportsCircleGateway===true,
        network:a.network,asset:a.asset.toLowerCase(),scheme:a.scheme,price:a.amount,payTo:a.payTo.toLowerCase(),
        lastUpdated:typeof listing.lastUpdated==='string'&&Number.isFinite(Date.parse(listing.lastUpdated))?new Date(listing.lastUpdated).toISOString():null};
      const hash=evidenceDigest(offer);if(!seen.has(hash))offers.push({hash,listing:offer});seen.add(hash);
    }
  }
  const next=Number(pagination.offset)+page.items.length;
  return {rawDigest:evidenceDigest(value),offers,skipped,offset:Number(pagination.offset),limit:Number(pagination.limit),total:Number(pagination.total),
    nextOffset:page.items.length && next<Number(pagination.total)?next:null};
}
export async function discoverCircle(query:string,offset:number,request:typeof fetch=fetch) {
  const url=new URL('https://api.circle.com/v2/x402/discovery/resources');
  url.search=new URLSearchParams({query,offset:String(offset),limit:'10',type:'http',supportsCircleGateway:'true'}).toString();
  let response:Response;
  try {response=await request(url,{method:'GET',redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(6000)});}
  catch{throw new PaymentError(503,'CIRCLE_DIRECTORY_UNAVAILABLE');}
  if(!response.ok||!response.body){await response.body?.cancel();throw new PaymentError(503,'CIRCLE_DIRECTORY_UNAVAILABLE');}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
  try{
    for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;
      if(length>1_000_000){await reader.cancel();throw new Error('Oversized directory page');}chunks.push(part.value);}
    const result=normalizeDiscovery(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    if(result.offset!==offset)throw new Error('Mismatched directory offset');
    return result;
  }catch{throw new PaymentError(502,'INVALID_CIRCLE_DIRECTORY_RESPONSE');}finally{reader.releaseLock();}
}
