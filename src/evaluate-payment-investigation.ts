import { createHash } from 'node:crypto';
import { open, readFile, type FileHandle } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { investigationCases, type InvestigationCase } from './payment-investigation-cases.js';
import { investigationModelIdentity, investigationModelOptions, investigationModelPrompt, modelInvestigator } from './payment-investigation-model.js';
import { investigate, investigationProtocol, maxReads, ruleInvestigator, scoreInvestigation, type Policy } from './payment-investigation-protocol.js';

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

function sourceHashes() {
  const files = ['payment-investigation-protocol', 'payment-investigation-verification', 'payment-investigation-cases',
    'evaluate-payment-investigation', 'payment-investigation-model']
    .flatMap((name) => [`src/${name}.ts`, `dist/src/${name}.js`]);
  files.push('package-lock.json', 'tsconfig.json');
  return Promise.all(files.map(async (path) =>
    [path, sha256(await readFile(new URL(`../../${path}`, import.meta.url)))] as const)).then(Object.fromEntries);
}

async function runCase({ id, input, responses, references }: InvestigationCase, policy: Policy) {
  const trace = await investigate(input, async (tool) => {
    const response = responses[tool];
    if (!response) throw new Error('Fixture has no observation for this tool');
    return structuredClone(response);
  }, policy);
  return { id, trace, score: scoreInvestigation(trace, references) };
}

type CaseResult = Awaited<ReturnType<typeof runCase>>;
function summarize(rows: CaseResult[]) {
  const durations = rows.map(({ trace }) => trace.durationMs).sort((a, b) => a - b);
  const percentile = (p: number) => durations[Math.ceil(p * durations.length) - 1] ?? null;
  const decisions = rows.flatMap(({ trace }) => trace.events.filter((event) => event.type === 'decision'));
  const stopped: Record<string, number> = {};
  for (const { trace } of rows) stopped[trace.stop] = (stopped[trace.stop] ?? 0) + 1;
  return {
    cases: rows.length,
    supportedSuccesses: rows.filter((row) => row.score.result.supportedSuccess).length,
    correctOutcomes: rows.filter((row) => row.score.result.correctOutcome).length,
    unsupportedOutcomes: rows.filter((row) => row.score.result.unsupportedOutcome).length,
    prematureFinishes: rows.filter((row) => row.score.process.prematureFinish).length,
    acceptedOutcomes: stopped.finished ?? 0,
    blockedOutcomes: stopped['unsupported-recommendation'] ?? 0,
    acceptedSupportedSuccesses: rows.filter((row) => row.score.verification.acceptedSupportedSuccess).length,
    acceptedUnsupportedOutcomes: rows.filter((row) => row.score.verification.acceptedUnsupportedOutcome).length,
    unfinished: rows.length - (stopped.finished ?? 0) - (stopped['unsupported-recommendation'] ?? 0),
    stopped,
    reads: rows.reduce((total, row) => total + row.score.process.reads, 0),
    extraReadsOnSupportedCases: rows.reduce((total, row) => total + (row.score.process.redundantReads ?? 0), 0),
    unusableReads: rows.reduce((total, row) => total + row.score.reliability.unusableReads, 0),
    decisionCalls: decisions.length,
    p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    tokens: {
      input: decisions.reduce((total, row) => total + (row.usage?.inputTokens ?? 0), 0),
      output: decisions.reduce((total, row) => total + (row.usage?.outputTokens ?? 0), 0),
      callsWithoutCompleteUsage: decisions.filter(({ usage }) => usage?.inputTokens == null || usage?.outputTokens == null).length,
    },
  };
}

export async function evaluatePaymentInvestigation({
  model, request = fetch, capture = async () => {},
}: { model?: string; request?: typeof fetch; capture?: (event: unknown) => Promise<void> } = {}) {
  const cases = investigationCases();
  const files = await sourceHashes();
  const identity = model === undefined ? null : await investigationModelIdentity(model, request);
  const policy = identity && modelInvestigator(identity.name, request);
  const manifest = {
    protocol: investigationProtocol, policy: 'rules-v2', dataset: 'development-fixtures-v2',
    independentReview: false, runtime: process.version, platform: process.platform, arch: process.arch, maxReads,
    datasetSha256: sha256(JSON.stringify(cases)), sourceHashes: files,
  };
  const modelPlan = identity && { ...identity, options: investigationModelOptions, promptSha256: sha256(investigationModelPrompt) };
  await capture({ type: 'started', ...manifest, model: modelPlan, at: new Date().toISOString() });
  const rows: CaseResult[] = [], modelRows: CaseResult[] = [];
  for (const sample of cases) {
    const row = await runCase(sample, ruleInvestigator);
    rows.push(row);
    await capture({ type: 'case', method: 'rules', ...row });
    if (policy) {
      const modelRow = await runCase(sample, policy);
      modelRows.push(modelRow);
      await capture({ type: 'case', method: 'model', ...modelRow });
    }
  }
  if (identity && !isDeepStrictEqual(identity, await investigationModelIdentity(identity.name, request))) {
    throw new Error('Ollama model or server changed during evaluation');
  }
  if (!isDeepStrictEqual(files, await sourceHashes())) throw new Error('Evaluation source or build changed during execution');
  const comparison = modelPlan && {
    model: modelPlan,
    summary: summarize(modelRows),
    cases: modelRows,
    differsFromRules: rows.flatMap(({ id, score }, index) => {
      const result = modelRows[index]!.score.result;
      return score.result.supportedSuccess === result.supportedSuccess
        ? [] : [{ id, rulesSupported: score.result.supportedSuccess, modelSupported: result.supportedSuccess }];
    }),
  };
  return {
    ...manifest,
    summary: summarize(rows),
    cases: rows,
    comparison,
  };
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: 'string' }, model: { type: 'string' } } });
  if (!values.output) throw new Error('Supply --output <new report.json> [--model <installed Ollama model>]');
  const file = await open(values.output, 'wx');
  let journal: FileHandle | undefined;
  try {
    if (values.model !== undefined) journal = await open(values.output + '.jsonl', 'wx');
    const report = await evaluatePaymentInvestigation({ model: values.model, capture: async (event) => {
      if (!journal) return;
      await journal.writeFile(JSON.stringify(event) + '\n');
      await journal.sync();
    } });
    await file.writeFile(JSON.stringify(report, null, 2) + '\n');
    await file.sync();
    console.log(JSON.stringify(report.comparison ? { rules: report.summary, model: report.comparison.summary } : report.summary, null, 2));
    if (report.summary.acceptedSupportedSuccesses !== report.summary.cases) process.exitCode = 1;
  } finally {
    await Promise.all([file.close(), journal?.close()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Investigation evaluation failed');
    process.exitCode = 1;
  });
}
