import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {test} from 'node:test';

test('a named finance operator corrects an invoice without changing its receipt or the payment journal', {timeout:60000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'supplier-pilot-trial-'));
  try{
    const out=join(dir,'trial');
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../../scripts/pilot-invoice-trial.mjs',import.meta.url)),'--output',out],{timeout:50000});
    const report=JSON.parse(await readFile(join(out,'result.json'),'utf8'));
    assert.equal(report.status,'passed');assert.equal(report.effectiveLines,99);assert.equal(report.originalReceipt.verified,true);
    assert.equal(report.attachment.missing,'clarify-contract');assert.equal(report.attachment.supplied,'provider-price');
    assert.equal(report.attachment.priorReceiptVerified,true);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('withdrawn supplier-only charges stay assigned until finance acknowledges the effective revision', {timeout:60000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'supplier-withdrawal-trial-'));
  try{
    const out=join(dir,'trial');
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../../scripts/pilot-withdrawal-trial.mjs',import.meta.url)),'--output',out],{timeout:50000});
    const report=JSON.parse(await readFile(join(out,'result.json'),'utf8'));
    assert.equal(report.omittedDisputesKeptOpen,2);
    assert.equal(report.returnedChargeRequiresFreshFinanceDecision,true);
    assert.equal(report.chargeReinstatedAfterClosure.status,'open');
    assert.deepEqual([report.payments,report.refunds],[0,0]);
  }finally{await rm(dir,{recursive:true,force:true});}
});
