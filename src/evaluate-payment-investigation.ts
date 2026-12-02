import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { investigationCases } from './payment-investigation-cases.js';
import { investigate, investigationProtocol, maxReads, ruleInvestigator, scoreInvestigation } from './payment-investigation-protocol.js';

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

export async function evaluatePaymentInvestigation() {
  const cases = investigationCases();
  const files = ['payment-investigation-protocol', 'payment-investigation-cases', 'evaluate-payment-investigation']
    .flatMap((name) => [`src/${name}.ts`, `dist/src/${name}.js`]);
  const sourceHashes = Object.fromEntries(await Promise.all(files.map(async (path) =>
    [path, sha256(await readFile(new URL(`../../${path}`, import.meta.url)))] as const)));
  const rows = [];
  for (const { id, input, responses, references } of cases) {
    const trace = await investigate(input, async (tool) => {
      const response = responses[tool];
      if (!response) throw new Error('Fixture has no observation for this tool');
      return structuredClone(response);
    }, ruleInvestigator);
    rows.push({ id, trace, score: scoreInvestigation(trace, references) });
  }
  const supported = rows.filter((row) => row.score.result.supportedSuccess).length;
  return {
    protocol: investigationProtocol, policy: 'rules-v1', dataset: 'development-fixtures-v1',
    independentReview: false, runtime: process.version, maxReads,
    datasetSha256: sha256(JSON.stringify(cases)), sourceHashes,
    summary: {
      cases: rows.length, supportedSuccesses: supported,
      correctOutcomes: rows.filter((row) => row.score.result.correctOutcome).length,
      unsupportedOutcomes: rows.filter((row) => row.score.result.unsupportedOutcome).length,
      unfinished: rows.filter((row) => row.trace.stop !== 'finished').length,
      reads: rows.reduce((total, row) => total + row.score.process.reads, 0),
      unusableReads: rows.reduce((total, row) => total + row.score.reliability.unusableReads, 0),
    },
    cases: rows,
  };
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: 'string' } } });
  if (!values.output) throw new Error('Supply --output <new report.json>');
  const report = await evaluatePaymentInvestigation();
  const file = await open(values.output, 'wx');
  try {
    await file.writeFile(JSON.stringify(report, null, 2) + '\n');
    await file.sync();
  } finally { await file.close(); }
  console.log(JSON.stringify(report.summary, null, 2));
  if (report.summary.supportedSuccesses !== report.summary.cases) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Investigation evaluation failed');
    process.exitCode = 1;
  });
}
