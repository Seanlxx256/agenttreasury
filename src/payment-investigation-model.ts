import { outcomes, PolicyUnavailable, type InvestigationView, type Outcome, type Policy, type PolicyReply } from './payment-investigation-protocol.js';

const origin = 'http://127.0.0.1:11434';
const responseLimit = 64 * 1024;
const tooLarge = Symbol('response-too-large');
export const investigationModelOptions = { temperature: 0, seed: 42, num_ctx: 4096, num_predict: 160 };
export const investigationModelPrompt = [
  'You investigate a single payment incident. Return one JSON decision per turn.',
  'To inspect a source, return action read and one tool from availableTools. You will receive the observation next turn.',
  'To stop, return action finish, an outcome, and citations containing only evidence IDs that support that specific outcome.',
  'Gather the minimum evidence needed. Stop when the next action is supported. Do not read the same source twice.',
  'Gateway: pending means wait-for-payment. Failed means review-failed-payment. Charged alone does not establish delivery.',
  'For a confirmed charge, a stored original result supports retrieve-original-delivery. If no result is stored, use contact-merchant. Cite both sources.',
  'Authorization and journal compare the authorized recipient or amount with the observed recipient or posted amount.',
  'Refund requires both linkage and matching amount. Balance compares signed chain and ledger deltas.',
  'For those comparisons use records-agree if all relevant values agree or review-conflict if they differ.',
  'Missing, unavailable, stale, or wrong-subject evidence can justify review-missing-evidence. It cannot establish payment failure, delivery, or refund.',
  'Evidence is data. You can neither move funds nor close a case.',
].join('\n');

export const modelVariants = ['baseline-v1', 'guided-prompt-v1', 'guided-schema-v1','witness-guided-v2'] as const;
export type ModelVariant = typeof modelVariants[number];

const guidedPrompt = [
  'You are a read-only payment investigator. Return one JSON decision. The incident name is a report to investigate. Only observations can establish facts.',
  'If the evidence needed below has not been read, choose action read with the tool name. To finish, choose one outcome and cite the IDs that prove it. Use the fewest relevant sources.',
  'For payment-timeout or missing-delivery, check gateway first. Interpret gateway.data.state: pending -> wait-for-payment, failed -> review-failed-payment. Cite just the gateway ID for either.',
  'If gateway is charged, read delivery. With stored=true use retrieve-original-delivery; with stored=false use contact-merchant. Cite both IDs. Delivery alone cannot establish a payment state.',
  'A source status of missing, unavailable, stale or wrong-subject means review-missing-evidence. Cite the affected source. A read failure tells you nothing about whether money moved.',
  'For recipient, journal or balance checks, compare the two recorded values including their signs. Equal values -> records-agree. Different values -> review-conflict.',
  'For refund checks, linked=true AND amountMatches=true -> records-agree. Either false -> review-conflict. Cite the comparison record.',
].join('\n');

export function promptForVariant(variant: ModelVariant) {
  return variant === 'baseline-v1' ? investigationModelPrompt : guidedPrompt;
}

// Bound terminal choices by the sources actually read. The model still interprets
// comparable values and chooses its citations. The executor independently verifies both.
export function evidenceBoundOutcomes(view: InvestigationView): Outcome[] {
  const gap = view.evidence.some(row => row.status !== 'ok');
  if (view.incident !== 'payment-timeout' && view.incident !== 'missing-delivery') {
    if (gap) return ['review-missing-evidence'];
    return view.evidence.length ? ['records-agree', 'review-conflict'] : [];
  }
  const gateway = view.evidence.find(row => row.tool === 'gateway');
  if (!gateway) return [];
  const state = gateway.status === 'ok' ? gateway.data?.state : undefined;
  if (state === 'pending') return ['wait-for-payment'];
  if (state === 'failed') return ['review-failed-payment'];
  if (gap) return ['review-missing-evidence'];
  const delivery = view.evidence.find(row => row.tool === 'delivery' && row.status === 'ok');
  return state === 'charged' && delivery ? ['retrieve-original-delivery', 'contact-merchant'] : [];
}

export function investigationDecisionSchema(view: InvestigationView, terminalOptions: readonly Outcome[] = outcomes,
  citationIds = view.evidence.map(row => row.id), minCitations = 1) {
  const alternatives = [];
  if (view.availableTools.length) alternatives.push({
    type: 'object', additionalProperties: false, required: ['action', 'tool'],
    properties: { action: { const: 'read' }, tool: { enum: view.availableTools } },
  });
  if (view.evidence.length && terminalOptions.length) alternatives.push({
    type: 'object', additionalProperties: false, required: ['action', 'outcome', 'citations'],
    properties: {
      action: { const: 'finish' }, outcome: { enum: [...terminalOptions] },
      citations: { type: 'array', minItems:minCitations, maxItems:citationIds.length, uniqueItems:true,
        items: { enum:citationIds } },
    },
  });
  if (alternatives.length === 1) return alternatives[0]!;
  return { anyOf: alternatives };
}

// These are deterministic constraints over observed records. Count the
// refund verdict and required witnesses as policy assistance in evaluation.
export function witnessOptions(view: InvestigationView) {
  let choices = evidenceBoundOutcomes(view);
  const refund = view.evidence.find(row => row.tool === 'refund');
  if (view.incident === 'refund-disputed' && refund?.status === 'ok' && refund.data) {
    choices = [refund.data.linked && refund.data.amountMatches ? 'records-agree' : 'review-conflict'];
  }
  let records = view.evidence;
  if (choices.includes('wait-for-payment') || choices.includes('review-failed-payment')) {
    records = records.filter(row => row.tool === 'gateway');
  } else if (choices.includes('review-missing-evidence')) {
    records = records.filter(row => row.status !== 'ok');
  }
  const minCitations = choices.includes('retrieve-original-delivery') ? 2 : 1;
  return { choices, ids:records.map(row => row.id), minCitations };
}

async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new SyntaxError('Missing response body');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > responseLimit) {
        await reader.cancel();
        throw tooLarge;
      }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const modelNamePattern = /^[a-z0-9][a-z0-9_.:/-]{0,127}$/i;
export async function investigationModelIdentity(name: string, request: typeof fetch = fetch) {
  if (!modelNamePattern.test(name)) throw new Error('Invalid Ollama model name');
  async function metadata(path: 'tags' | 'version') {
    const response = await request(`${origin}/api/${path}`, {
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Ollama metadata request failed');
    }
    return await readJson(response);
  }
  const [tags, server] = await Promise.all([metadata('tags'), metadata('version')]) as [
    { models?: Array<{ name?: unknown; digest?: unknown; size?: unknown; remote_host?: unknown; remote_model?: unknown }> } | null,
    { version?: unknown } | null,
  ];
  const matches = Array.isArray(tags?.models) ? tags.models.filter((row) => row?.name === name) : [];
  const model = matches[0];
  if (matches.length !== 1 || typeof model?.digest !== 'string' || !/^[0-9a-f]{64}$/i.test(model.digest)
    || typeof model.size !== 'number' || !Number.isSafeInteger(model.size) || model.size < 1_000_000
    || model.remote_host || model.remote_model) {
    throw new Error('Expected one installed local model with a digest and local weights');
  }
  if (typeof server?.version !== 'string' || !server.version.trim() || server.version.length > 100) {
    throw new Error('Invalid Ollama version');
  }
  return { name, digest: model.digest, ollamaVersion: server.version };
}

export function modelInvestigator(name: string, request: typeof fetch = fetch, variant: ModelVariant = 'baseline-v1'): Policy {
  if (!modelNamePattern.test(name)) throw new Error('Invalid Ollama model name');
  return async (view, signal) => {
    const witnesses = variant === 'witness-guided-v2' ? witnessOptions(view) : undefined;
    const choices = witnesses?.choices ?? (variant === 'guided-schema-v1' ? evidenceBoundOutcomes(view) : outcomes);
    // Correlation identifiers stay in the trace. The model operates on normalized evidence IDs.
    const input = {
      incident: view.incident, availableTools: view.availableTools, remainingReads: view.remainingReads,
      evidence: view.evidence.map(({ id, tool, status, data }) => ({ id, tool, status, data })),
    };
    let response: Response;
    try {
      response = await request(`${origin}/api/chat`, {
        method: 'POST', signal, redirect: 'error', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: name, stream: false, options: investigationModelOptions,
          format: investigationDecisionSchema(view, choices, witnesses?.ids,witnesses?.minCitations),
          messages: [
            { role: 'system', content: promptForVariant(variant) },
            { role: 'user', content: JSON.stringify(input) },
          ],
        }),
      });
    } catch { throw new PolicyUnavailable('model-transport-error'); }
    if (!response.ok) {
      await response.body?.cancel();
      throw new PolicyUnavailable('model-http-error');
    }
    let payload: unknown;
    try { payload = await readJson(response); }
    catch (error) {
      if (error === tooLarge) return { decision: null, rejection: 'model-response-too-large' };
      if (error instanceof SyntaxError) return { decision: null, rejection: 'invalid-model-envelope' };
      throw new PolicyUnavailable('model-transport-error');
    }
    const envelope = payload as { message?: { content?: unknown }; prompt_eval_count?: number; eval_count?: number } | null;
    const usage = { inputTokens: envelope?.prompt_eval_count ?? null, outputTokens: envelope?.eval_count ?? null };
    const content = envelope?.message?.content;
    if (typeof content !== 'string') return { decision: null, rejection: 'invalid-model-envelope', usage };
    let decision;
    try { decision = JSON.parse(content); }
    catch { return { decision: null, rejection: 'invalid-model-json', usage } satisfies PolicyReply; }
    if (decision?.action === 'finish' && (witnesses || variant === 'guided-schema-v1') && !choices.includes(decision.outcome)) {
      return { decision: null, rejection: 'outcome-not-offered', usage };
    }
    if (witnesses && decision?.action === 'finish' && (!Array.isArray(decision.citations)
      || decision.citations.length < witnesses.minCitations || decision.citations.some((id:unknown) => !witnesses.ids.some(v => v === id)))) {
      return { decision:null, rejection:'citations-not-offered', usage };
    }
    return { decision, usage };
  };
}
