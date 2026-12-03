import { createHash } from 'node:crypto';
import { open, readFile, type FileHandle } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { investigationCases, type InvestigationCase } from './payment-investigation-cases.js';
import { investigationModelIdentity, investigationModelOptions, modelInvestigator, modelVariants,
  promptForVariant, type ModelVariant } from './payment-investigation-model.js';
import { investigate, investigationProtocol, maxReads, ruleInvestigator, scoreInvestigation, type Policy } from './payment-investigation-protocol.js';
import { loadFrozenPaymentReview, loadSimulatedPaymentReview } from './payment-investigation-review.js';

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

function sourceHashes(reviewed: boolean) {
  const files = ['payment-investigation-protocol', 'payment-investigation-verification', 'payment-investigation-cases',
    'evaluate-payment-investigation', 'payment-investigation-model', ...(reviewed ? ['payment-investigation-review','claim-review'] : [])]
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
  const cited = rows.reduce((n,row) => n + row.score.citations.cited,0);
  const matched = rows.reduce((n,row) => n + row.score.citations.matched,0);
  return {
    cases: rows.length,
    citations: { matched, cited, precision: cited ? matched / cited : null },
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
  model, variant = 'baseline-v1', review, simulatedReview, request = fetch, capture = async () => {},
}: { model?: string; variant?: ModelVariant; review?: { source: string; frozen: string }; simulatedReview?: string; request?: typeof fetch; capture?: (event: unknown) => Promise<void> } = {}) {
  if (!modelVariants.includes(variant)) throw new Error('Unknown investigation model variant');
  if (variant !== 'baseline-v1' && (!model || review)) {
    throw new Error('Candidate variants require a model and a development or simulated-label run');
  }
  if (review && simulatedReview !== undefined) throw new Error('Choose either frozen human labels or simulated labels');
  if ((review || simulatedReview !== undefined) && !model) throw new Error('The paired comparison requires a model');
  const loadReview = () => review ? loadFrozenPaymentReview(review.source,review.frozen)
    : simulatedReview !== undefined ? loadSimulatedPaymentReview(simulatedReview) : undefined;
  const reviewed = await loadReview();
  const evaluationMode = simulatedReview !== undefined ? 'simulated-labels' : review ? 'human-labels-frozen' : 'development';
  const cases = reviewed?.cases ?? investigationCases();
  const files = await sourceHashes(!!reviewed);
  const identity = model === undefined ? null : await investigationModelIdentity(model, request);
  const policy = identity && modelInvestigator(identity.name, request, variant);
  const manifest = {
    evaluationMode, protocol: investigationProtocol, policy: 'rules-v2', dataset: reviewed?.provenance.dataset ?? 'development-fixtures-v2',
    ...(reviewed && {review:reviewed.provenance,attemptsPerMethodPerCase:1,primaryMetric:'acceptedSupportedSuccesses'}),
    ...(evaluationMode === 'simulated-labels' && variant !== 'baseline-v1' && { purpose: 'known-case-regression' }),
    independentReview: false, runtime: process.version, platform: process.platform, arch: process.arch, maxReads,
    datasetSha256: sha256(JSON.stringify(cases)), sourceHashes: files,
  };
  const modelPlan = identity && { ...identity, variant, options: investigationModelOptions, promptSha256: sha256(promptForVariant(variant)) };
  await capture({ type: 'started', ...manifest, model: modelPlan, at: new Date().toISOString() });
  const rows: CaseResult[] = [], modelRows: CaseResult[] = [];
  for (const sample of cases) {
    const row = await runCase(sample, ruleInvestigator);
    rows.push(row);
    await capture({ type: 'case', evaluationMode, method: 'rules', ...row });
    if (policy) {
      const modelRow = await runCase(sample, policy);
      modelRows.push(modelRow);
      await capture({ type: 'case', evaluationMode, method: 'model', ...modelRow });
    }
  }
  if (identity && !isDeepStrictEqual(identity, await investigationModelIdentity(identity.name, request))) {
    throw new Error('Ollama model or server changed during evaluation');
  }
  if (!isDeepStrictEqual(files, await sourceHashes(!!reviewed))) throw new Error('Evaluation source or build changed during execution');
  if (reviewed && !isDeepStrictEqual(reviewed.provenance,(await loadReview())?.provenance)) {
    throw new Error('Reviewed evaluation artifacts changed during execution');
  }
  const pairedCases = modelRows.map((row,index) => ({id:row.id,incident:row.trace.input.incident,
    rulesAcceptedSupported:rows[index]!.score.verification.acceptedSupportedSuccess,
    modelAcceptedSupported:row.score.verification.acceptedSupportedSuccess}));
  const comparison = modelPlan && {
    model: modelPlan,
    summary: summarize(modelRows),
    ...(reviewed && { paired: {cases:pairedCases,
      both:pairedCases.filter(r => r.rulesAcceptedSupported && r.modelAcceptedSupported).length,
      rulesOnly:pairedCases.filter(r => r.rulesAcceptedSupported && !r.modelAcceptedSupported).length,
      modelOnly:pairedCases.filter(r => !r.rulesAcceptedSupported && r.modelAcceptedSupported).length,
      neither:pairedCases.filter(r => !r.rulesAcceptedSupported && !r.modelAcceptedSupported).length} }),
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
  const { values } = parseArgs({ options: { output: { type: 'string' }, model: { type: 'string' }, variant: { type: 'string' },
    review:{type:'string'}, frozen:{type:'string'}, 'simulated-review':{type:'string'} } });
  if (!values.output) throw new Error('Supply --output <new report.json> [--model <installed Ollama model>]');
  const variant = modelVariants.find(name => name === (values.variant ?? 'baseline-v1'));
  if (!variant) throw new Error(`Choose --variant from ${modelVariants.join(', ')}`);
  if ((values.review !== undefined || values.frozen !== undefined) && (!values.review || !values.frozen || !values.model)) {
    throw new Error('Supply --review ORIGINAL --frozen LABELS --model INSTALLED_MODEL for the reviewed comparison');
  }
  const review = values.review && values.frozen ? {source:values.review,frozen:values.frozen} : undefined;
  const output = values.output;
  let file: FileHandle | undefined, journal: FileHandle | undefined;
  try {
    const report = await evaluatePaymentInvestigation({ model: values.model, variant, review, simulatedReview:values['simulated-review'], capture: async (event) => {
      if (!file) {
        file = await open(output, 'wx');
        if (values.model !== undefined) journal = await open(output + '.jsonl', 'wx');
      }
      if (!journal) return;
      await journal.writeFile(JSON.stringify(event) + '\n');
      await journal.sync();
    } });
    if (!file) throw new Error('Evaluation did not start');
    await file.writeFile(JSON.stringify(report, null, 2) + '\n');
    await file.sync();
    console.log(JSON.stringify(report.comparison ? { evaluationMode:report.evaluationMode, rules: report.summary, model: report.comparison.summary } : report.summary, null, 2));
    if (report.evaluationMode === 'development' && report.summary.acceptedSupportedSuccesses !== report.summary.cases) process.exitCode = 1;
  } finally {
    await Promise.all([file?.close(), journal?.close()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Investigation evaluation failed');
    process.exitCode = 1;
  });
}
