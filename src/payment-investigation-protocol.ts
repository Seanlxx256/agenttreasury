import { comparisonAgrees, verifyRecommendation, type RecommendationVerification } from './payment-investigation-verification.js';

export const investigationProtocol = 'payment-investigation-v2';
export const maxReads = 3;

export type ToolData = {
  gateway: { state: 'pending' | 'charged' | 'failed' };
  delivery: { stored: boolean };
  authorization: { authorizedRecipient: string; observedRecipient: string };
  journal: { authorizedAmount: string; postedAmount: string };
  refund: { linked: boolean; amountMatches: boolean };
  balance: { chainDelta: string; ledgerDelta: string };
};

export type Tool = keyof ToolData;
export const incidentTools = {
  'payment-timeout': ['gateway', 'delivery'],
  'missing-delivery': ['delivery', 'gateway'],
  'recipient-mismatch': ['authorization'],
  'amount-mismatch': ['journal'],
  'refund-disputed': ['refund'],
  'balance-discrepancy': ['balance'],
} as const satisfies Record<string, readonly Tool[]>;

export type Incident = keyof typeof incidentTools;
export type InvestigationInput = { incident: Incident; subject: string; revision: string };
export const outcomes = [
  'wait-for-payment', 'review-failed-payment', 'retrieve-original-delivery', 'contact-merchant',
  'review-conflict', 'review-missing-evidence', 'records-agree',
] as const;
export type Outcome = typeof outcomes[number];
export type EvidenceStatus = 'ok' | 'missing' | 'unavailable' | 'stale' | 'wrong-subject';
type SourceRecord = { subject: string; revision: string; sourceRef: string };
export type Observation<T extends Tool> = SourceRecord & (
  { status: 'ok'; data: ToolData[T] } | { status: 'missing' | 'unavailable' }
);
type Evidence<T extends Tool> = {
  id: string; tool: T; status: EvidenceStatus; sourceRef: string | null;
  data?: ToolData[T];
};
export type EvidenceRecord = { [T in Tool]: Evidence<T> }[Tool];

export type Decision =
  | { action: 'read'; tool: Tool }
  | { action: 'finish'; outcome: Outcome; citations: string[] };
type Finish = Extract<Decision, { action: 'finish' }>;
export type InvestigationView = InvestigationInput & {
  availableTools: Tool[]; remainingReads: number; evidence: EvidenceRecord[];
};
export type PolicyReply = {
  decision: unknown;
  usage?: { inputTokens: number | null; outputTokens: number | null };
  rejection?: 'invalid-model-json' | 'invalid-model-envelope' | 'model-response-too-large' | 'outcome-not-offered' | 'citations-not-offered';
};
export class PolicyUnavailable extends Error {
  constructor(readonly reason: 'model-http-error' | 'model-transport-error') { super(reason); }
}
export type Policy = (view: InvestigationView, signal: AbortSignal) => Promise<PolicyReply>;
export type ReadEvidence = <T extends Tool>(tool: T, signal: AbortSignal) => Promise<Observation<T>>;

export type TraceEvent =
  | { type: 'decision'; availableTools: Tool[]; decision: Decision | null; rejection: string | null;
      durationMs: number; usage: NonNullable<PolicyReply['usage']> | null }
  | { type: 'read'; evidence: EvidenceRecord; failure: 'timeout' | 'read-error' | 'invalid-record' | null; durationMs: number }
  | { type: 'verification'; result: RecommendationVerification };
export type InvestigationTrace = {
  protocol: typeof investigationProtocol; input: InvestigationInput; events: TraceEvent[];
  stop: 'finished' | 'unsupported-recommendation' | 'invalid-decision' | 'policy-unavailable' | 'policy-timeout' | 'cancelled';
  acceptedRecommendation: Finish | null;
  durationMs: number;
};

function validateDecision(value: unknown, view: InvestigationView): { decision: Decision } | { rejection: string } {
  if (value === null || typeof value !== 'object') return { rejection: 'invalid-shape' };
  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate).sort().join(',');
  if (candidate.action === 'read' && keys === 'action,tool') {
    const tool = view.availableTools.find((option) => option === candidate.tool);
    return tool ? { decision: { action: 'read', tool } } : { rejection: 'tool-not-offered' };
  }
  if (candidate.action !== 'finish' || keys !== 'action,citations,outcome') return { rejection: 'invalid-shape' };
  const outcome = outcomes.find((option) => option === candidate.outcome);
  if (!outcome) return { rejection: 'invalid-outcome' };
  const citations = candidate.citations;
  if (!Array.isArray(citations) || !citations.length || citations.length > maxReads
    || new Set(citations).size !== citations.length
    || !citations.every((id) => view.evidence.some((record) => record.id === id))) {
    return { rejection: 'invalid-citations' };
  }
  return { decision: { action: 'finish', outcome, citations: [...citations] } };
}

const deadline = Symbol('deadline');
const invalidRecord = Symbol('invalid-record');
async function bounded<T>(ms: number, call: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal) {
  parent?.throwIfAborted();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      cancel = () => { reject(parent?.reason); controller.abort(); };
      parent?.addEventListener('abort',cancel,{once:true});
      timer = setTimeout(() => { reject(deadline); controller.abort(); }, ms);
    });
    return await Promise.race([timeout, call(controller.signal)]);
  } finally { clearTimeout(timer); if (cancel) parent?.removeEventListener('abort',cancel); }
}

function projectData(tool: Tool, data: unknown): ToolData[Tool] {
  if (!data || typeof data !== 'object') throw invalidRecord;
  const fields = data as Record<string, unknown>;
  const string = (key: string, format: RegExp) => {
    const value = fields[key];
    if (typeof value !== 'string' || value.length > 128 || !format.test(value)) throw invalidRecord;
    return value;
  };
  const boolean = (key: string) => {
    const value = fields[key];
    if (typeof value !== 'boolean') throw invalidRecord;
    return value;
  };
  const units = /^(?:0|-?[1-9][0-9]*)$/;
  const recipient = /^[a-z0-9-]+$/i;
  switch (tool) {
    case 'gateway': {
      const state = (['pending', 'charged', 'failed'] as const).find((value) => value === fields.state);
      if (!state) throw invalidRecord;
      return { state };
    }
    case 'delivery': return { stored: boolean('stored') };
    case 'authorization': return {
      authorizedRecipient: string('authorizedRecipient', recipient).toLowerCase(),
      observedRecipient: string('observedRecipient', recipient).toLowerCase(),
    };
    case 'journal': return { authorizedAmount: string('authorizedAmount', units), postedAmount: string('postedAmount', units) };
    case 'refund': return { linked: boolean('linked'), amountMatches: boolean('amountMatches') };
    case 'balance': return { chainDelta: string('chainDelta', units), ledgerDelta: string('ledgerDelta', units) };
  }
}

async function collect<T extends Tool>(tool: T, input: InvestigationInput, read: ReadEvidence, id: string, timeoutMs: number, parent?: AbortSignal) {
  const started = performance.now();
  let failure: Extract<TraceEvent, { type: 'read' }>['failure'] = null;
  let evidence: Evidence<T>;
  try {
    const result = await bounded(timeoutMs, (signal) => read(tool, signal),parent);
    if (!result || !['ok', 'missing', 'unavailable'].includes(result.status)
      || typeof result.subject !== 'string' || typeof result.revision !== 'string'
      || typeof result.sourceRef !== 'string' || result.sourceRef.length > 128
      || !/^[a-z0-9:_-]+$/i.test(result.sourceRef)) throw invalidRecord;
    const status = result.subject !== input.subject ? 'wrong-subject'
      : result.revision !== input.revision ? 'stale' : result.status;
    evidence = { id, tool, status, sourceRef: status === 'wrong-subject' ? null : result.sourceRef };
    if (status === 'ok' && result.status === 'ok') evidence.data = projectData(tool, result.data) as ToolData[T];
  } catch (error) {
    failure = error === deadline ? 'timeout' : error === invalidRecord ? 'invalid-record' : 'read-error';
    evidence = { id, tool, status: 'unavailable', sourceRef: null };
  }
  return { type: 'read' as const, evidence: evidence as EvidenceRecord, failure, durationMs: performance.now() - started };
}

export async function investigate(input: InvestigationInput, read: ReadEvidence, policy: Policy,
  { policyMs = 45_000, readMs = 6_000, signal }: {policyMs?:number;readMs?:number;signal?:AbortSignal} = {}): Promise<InvestigationTrace> {
  const started = performance.now();
  const task: InvestigationInput = { incident: input.incident, subject: input.subject, revision: input.revision };
  const events: TraceEvent[] = [], evidence: EvidenceRecord[] = [];
  const done = (stop: InvestigationTrace['stop'], acceptedRecommendation: Finish | null = null): InvestigationTrace => ({
    protocol: investigationProtocol, input: task, events, stop, acceptedRecommendation, durationMs: performance.now() - started,
  });

  for (;;) {
    if (signal?.aborted) return done('cancelled');
    const availableTools: Tool[] = evidence.length < maxReads
      ? incidentTools[task.incident].filter((tool) => !evidence.some((row) => row.tool === tool)) : [];
    const view = { ...task, availableTools, remainingReads: maxReads - evidence.length, evidence };
    const turnStart = performance.now();
    let reply: PolicyReply;
    try { reply = await bounded(policyMs, (turnSignal) => policy(structuredClone(view), turnSignal),signal); }
    catch (error) {
      const stop = signal?.aborted ? 'cancelled' : error === deadline ? 'policy-timeout' : 'policy-unavailable';
      const rejection = error instanceof PolicyUnavailable ? error.reason : stop;
      events.push({ type: 'decision', availableTools, decision: null, rejection,
        durationMs: performance.now() - turnStart, usage: null });
      return done(stop);
    }
    const parsed = reply?.rejection ? { rejection: reply.rejection } : validateDecision(reply?.decision, view);
    const usage = reply?.usage && {
      inputTokens: tokenCount(reply.usage.inputTokens), outputTokens: tokenCount(reply.usage.outputTokens),
    };
    events.push({ type: 'decision', availableTools, decision: 'decision' in parsed ? parsed.decision : null,
      rejection: 'rejection' in parsed ? parsed.rejection : null,
      durationMs: performance.now() - turnStart, usage: usage ?? null });
    if ('rejection' in parsed) return done('invalid-decision');
    if (parsed.decision.action === 'finish') {
      const verification = verifyRecommendation(parsed.decision, evidence);
      events.push({ type: 'verification', result: verification });
      return verification.status === 'accepted'
        ? done('finished', parsed.decision) : done('unsupported-recommendation');
    }
    const event = await collect(parsed.decision.tool, task, read, `evidence-${evidence.length + 1}`, readMs, signal);
    events.push(event);
    evidence.push(event.evidence);
  }
}

function tokenCount(value: number | null) {
  return value !== null && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export const ruleInvestigator: Policy = async (view) => {
  const finish = (outcome: Outcome, ...rows: EvidenceRecord[]): PolicyReply => ({
    decision: { action: 'finish', outcome, citations: rows.map((row) => row.id) },
  });
  const gateway = view.evidence.find((row) => row.tool === 'gateway');
  if (gateway?.data?.state === 'pending') return finish('wait-for-payment', gateway);
  if (gateway?.data?.state === 'failed') return finish('review-failed-payment', gateway);
  const gap = view.evidence.find((row) => row.status !== 'ok');
  if (gap) return finish('review-missing-evidence', gap);
  const tool = view.availableTools[0];
  if (tool) return { decision: { action: 'read', tool } };
  const delivery = view.evidence.find((row) => row.tool === 'delivery');
  if (gateway && delivery?.data) {
    return finish(delivery.data.stored ? 'retrieve-original-delivery' : 'contact-merchant', gateway, delivery);
  }
  const row = view.evidence[0]!;
  const agrees = comparisonAgrees(row);
  if (agrees === null) return finish('review-missing-evidence', row);
  return finish(agrees ? 'records-agree' : 'review-conflict', row);
};

export type Reference = { outcome: Outcome; witnesses: Array<{ tool: Tool; status: EvidenceStatus }> };

export function scoreInvestigation(trace: InvestigationTrace, references: readonly Reference[]) {
  const reads = trace.events.filter((event) => event.type === 'read');
  const decisions = trace.events.filter((event) => event.type === 'decision');
  const final = decisions.at(-1)?.decision;
  const finish: Finish | null = final?.action === 'finish' ? final : null;
  const hasWitness = (reference: Reference, records: EvidenceRecord[]) =>
    reference.witnesses.every(({ tool, status }) => records.some((row) => row.tool === tool && row.status === status));
  const cited = reads.map(({ evidence }) => evidence).filter((row) => finish?.citations.includes(row.id));
  const matching = references.filter((ref) => ref.outcome === finish?.outcome);
  const supporting = matching.find((ref) => hasWitness(ref, cited) && cited.length === ref.witnesses.length);
  const matchedCitations = Math.max(0, ...matching.map(ref => cited.filter(row =>
    ref.witnesses.some(witness => witness.tool === row.tool && witness.status === row.status)).length));
  const verification = trace.events.find((event) => event.type === 'verification')?.result ?? null;
  return {
    citations: { matched: matchedCitations, cited: cited.length },
    result: {
      correctOutcome: matching.length > 0,
      supportedSuccess: supporting !== undefined,
      unsupportedOutcome: finish !== null && supporting === undefined,
    },
    verification: {
      result: verification,
      acceptedSupportedSuccess: verification?.status === 'accepted' && supporting !== undefined,
      acceptedUnsupportedOutcome: verification?.status === 'accepted' && supporting === undefined,
    },
    process: {
      reads: reads.length,
      redundantReads: supporting ? reads.length - supporting.witnesses.length : null,
      prematureFinish: finish !== null && !references.some((ref) => hasWitness(ref, reads.map((row) => row.evidence))),
      invalidDecisions: trace.stop === 'invalid-decision' ? 1 : 0,
    },
    reliability: {
      stop: trace.stop,
      unusableReads: reads.filter((row) => row.evidence.status !== 'ok').length,
      readTimeouts: reads.filter((row) => row.failure === 'timeout').length,
      readErrors: reads.filter((row) => row.failure === 'read-error').length,
      invalidRecords: reads.filter((row) => row.failure === 'invalid-record').length,
      durationMs: trace.durationMs,
    },
  };
}
