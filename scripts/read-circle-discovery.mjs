import {parseArgs} from 'node:util';
import {writeFile} from 'node:fs/promises';
import {discoverCircle} from '../dist/src/procurement-discovery.js';

const {values}=parseArgs({options:{query:{type:'string'},offset:{type:'string'},output:{type:'string'}}});
const offset=Number(values.offset??0);
if(!values.query||values.query.length>120||!Number.isSafeInteger(offset)||offset<0||!values.output)throw new Error('Supply --query TERM [--offset 0] --output NEW_FILE.json');
const page=await discoverCircle(values.query,offset);
await writeFile(values.output,JSON.stringify({source:'circle-public',endpoint:'https://api.circle.com/v2/x402/discovery/resources',query:values.query,
  capturedAt:new Date().toISOString(),page},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({catalogTotal:page.total,retainedPaymentOptions:page.offers.length,skipped:page.skipped,nextOffset:page.nextOffset,rawDigest:page.rawDigest}));
