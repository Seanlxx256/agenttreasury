import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { verifySupplierHandoff } from '../../../dist/src/verify-supplier-handoff.js';
import { evidenceDigest } from '../../../dist/src/gateway-balance-evidence.js';

const {values} = parseArgs({options:{input:{type:'string'},output:{type:'string'}}});
assert.ok(values.input, 'Supply a cold restore proof directory');
const input = resolve(values.input);
const pins = JSON.parse(await readFile(join(input,'restore-result.json'),'utf8')).receipts;
const packets = new Map();
for (const filename of (await readdir(input)).filter(f=>f.endsWith('.json'))) {
  const entry = JSON.parse(await readFile(join(input,filename),'utf8'));
  if (entry.content?.format !== 'agenttreasury.supplier-review.v1') continue;
  assert.ok(!packets.has(entry.receipt.id));
  packets.set(entry.receipt.id,{entry,filename});
}
assert.equal(pins.length,6);
assert.equal(packets.size,pins.length);
const rows = [];
for (const pin of pins) {
  const {entry,filename} = packets.get(pin.id);
  assert.equal(evidenceDigest(entry),pin.packetSha256);
  const result = await verifySupplierHandoff(entry,pin.receiptSha256);
  assert.ok(result.verified && result.externallyPinned);
  rows.push({receiptId:pin.id,filename,packetSha256:pin.packetSha256,receiptSha256:pin.receiptSha256,
             groundedObservations:result.groundedObservations,sourceRecords:result.verifiedSourceRecords,adviceStatus:result.adviceStatus});
}
const report = {passed:true,verified:rows.length,rows,scope:'Offline replay against the separately saved pre-restore pins of one disposable buyer. No database, model or network call.'};
if (values.output) await writeFile(values.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({passed:true,verified:rows.length,groundedObservations:rows.reduce((n,r)=>n+r.groundedObservations,0)}));
