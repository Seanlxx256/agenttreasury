import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prepareTraining} from '../src/payment-training-export.js';
import {paymentReviewPacket} from '../src/payment-investigation-review.js';

test('action training export refuses held-out evidence and unsupported teacher actions and isolates source families',async()=>{
  const create=(n:number)=>({id:'tr-'+n,family:'family-'+n,incident:'amount-mismatch' as const,
    observations:{journal:{status:'ok',data:{authorizedAmount:String(8211+n),postedAmount:String(4422+n)}}},
    checks:['journal' as const],outcome:'review-conflict' as const,citations:['journal' as const],reviewer:'test-only',
    purpose:'training' as const,approvedForTraining:true as const,reviewedAt:'2025-01-01T00:00:00Z'});
  const a=create(1),b=create(2);
  const planned=await prepareTraining({provenance:'simulation',cases:[a,b]});
  assert.equal(planned.manifest.eligibleForHumanDataExperiment,false);
  assert.deepEqual([planned.training.length,planned.valid.length],[2,2]);
  assert.ok(!planned.manifest.trainFamilies.includes(planned.manifest.validationFamilies[0]!));
  assert.doesNotMatch(JSON.stringify(planned.training),/test-only|family-|sourceRef/);
  assert.ok(!JSON.parse(planned.training[0]!.messages[1]!.content).evidence.length);
  await assert.rejects(prepareTraining({provenance:'simulation',cases:[{...a,id:'PI-01'}]}),/held-out/);
  const row=(await paymentReviewPacket()).cases[0]!;
  await assert.rejects(prepareTraining({provenance:'simulation',cases:[{...a,id:'renamed',incident:row.incident,observations:row.observations,checks:['gateway'],citations:['gateway'],outcome:'review-missing-evidence'}]}),/protected PI/);
  await assert.rejects(prepareTraining({provenance:'simulation',cases:[a,{...a,id:'duplicate',family:'another'}]}),/Duplicated/);
  await assert.rejects(prepareTraining({provenance:'simulation',cases:[{...a,outcome:'records-agree'}]}),/unsupported/);
  assert.equal((await prepareTraining({provenance:'human-reviewed',cases:[]})).manifest.eligibleForHumanDataExperiment,false);
});
