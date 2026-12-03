import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readBoundedReview } from './claim-review.js';
import { comparePaymentReviews, freezePaymentReview, paymentReviewPacket, validatePaymentReview } from './payment-investigation-review.js';
import { outcomes } from './payment-investigation-protocol.js';

export async function paymentReviewCli(args: string[]) {
  const {positionals:[action,...extra],values} = parseArgs({args,allowPositionals:true,options:{review:{type:'string'},second:{type:'string'},simulated:{type:'boolean'},output:{type:'string'}}});
  if (!extra.length && action === 'compare' && values.review && values.second && values.output) {
    const agreement=await comparePaymentReviews(values.review,values.second,values.simulated);
    await writeFile(values.output,JSON.stringify(agreement,null,2)+'\n',{flag:'wx',mode:0o600});
    return agreement.identicalPathSets+' / '+agreement.caseCount+' cases have identical accepted paths. '+agreement.adjudicationQueue.length+' queued for review; no labels frozen.';
  }
  if(values.second!==undefined||values.simulated!==undefined)throw new Error('Use --second and --simulated only with compare');
  if (!extra.length && action === 'prepare' && values.output && !values.review) {
    const template = await readFile(new URL('../../benchmarks/payment-investigation-review-v1/reviewer.template.html',import.meta.url),'utf8');
    const data = JSON.stringify({packet:await paymentReviewPacket(),outcomes}).replaceAll('<','\\u003c');
    await writeFile(values.output,template.replace('__REVIEW_PACKET__',() => data),{flag:'wx'});
    return 'Blank offline form prepared for 12 cases.';
  }
  if (!extra.length && action === 'validate' && values.review && !values.output) {
    const review = await validatePaymentReview((await readBoundedReview(values.review)).value);
    return 'Validated ' + review.cases.length + ' completed cases. Reviewer relationship: ' + review.reviewer.relationship;
  }
  if (!extra.length && action === 'freeze' && values.review && values.output) {
    const frozen = await freezePaymentReview(values.review);
    await writeFile(values.output,JSON.stringify(frozen,null,2) + '\n',{flag:'wx',mode:0o600});
    return 'Froze ' + frozen.cases.length + ' cases. Label digest: ' + frozen.labelsSha256;
  }
  throw new Error('Use prepare --output NEW.html, validate --review RETURNED.json, compare --review A.json --second B.json --output DIFF.json [--simulated], or freeze --review RETURNED.json --output NEW.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  paymentReviewCli(process.argv.slice(2)).then(console.log).catch(error => {
    console.error(error instanceof Error ? error.message : 'Review command failed'); process.exitCode = 1;
  });
}
