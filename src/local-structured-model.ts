import {investigationModelOptions} from './payment-investigation-model.js';

export type LocalMessage={role:'system'|'user'|'assistant';content:string};
export async function localStructuredReply(model:string,messages:LocalMessage[],schema:unknown,signal:AbortSignal,
  request:typeof fetch=fetch,numPredict=100) {
  if(!/^[a-z0-9][a-z0-9_.:/-]{0,127}$/i.test(model))throw new Error('Invalid model name');
  const response=await request('http://127.0.0.1:11434/api/chat',{method:'POST',redirect:'error',signal,headers:{'content-type':'application/json'},
    body:JSON.stringify({model,stream:false,options:{...investigationModelOptions,num_predict:numPredict},format:schema,messages})});
  if(!response.ok||!response.body){await response.body?.cancel();throw new Error('Local model unavailable');}
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let count=0;
  try{for(;;){const chunk=await reader.read();if(chunk.done)break;count+=chunk.value.length;
    if(count>32*1024){await reader.cancel();throw new Error('Local model response too large');}parts.push(chunk.value);}}
  finally{reader.releaseLock();}
  const result=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if(result.done!==true||typeof result.message?.content!=='string')throw new Error('Incomplete local model reply');
  return {value:JSON.parse(result.message.content) as unknown,usage:{
    input:Number.isSafeInteger(result.prompt_eval_count)?result.prompt_eval_count as number:0,
    output:Number.isSafeInteger(result.eval_count)?result.eval_count as number:0}};
}
