import { isDeepStrictEqual } from 'node:util';
import { digest, readBoundedReview } from './claim-review.js';
import type { InvestigationCase } from './payment-investigation-cases.js';
import { outcomes, type EvidenceStatus, type Incident, type Observation, type Outcome, type Tool, type ToolData } from './payment-investigation-protocol.js';

const packetPath = new URL('../../benchmarks/payment-investigation-review-v1/review.json', import.meta.url);
export const packetDigest = '77c79af6c062ba74df2809a67890d22a503bf81ef6a85a38e9e2b23bf9baca83';
type PacketObservation<T extends Tool> = { status: 'ok'; data: ToolData[T] } | { status: Exclude<EvidenceStatus, 'ok'> };
type PacketCase = { id: string; incident: Incident; observations: { [T in Tool]?: PacketObservation<T> }; review: null };
type BlankPacket = { schemaVersion: 1; dataset: string; reviewer: null; cases: PacketCase[] };
type Alternative = { outcome: Outcome; sources: Tool[] };
type Labels = { acceptable: Alternative[]; rationale: string; openQuestions: string[] };

export async function paymentReviewPacket(): Promise<BlankPacket> {
  const file = await readBoundedReview(packetPath);
  if (file.digest !== packetDigest) throw new Error('The v1 blind packet changed. Publish a new dataset version.');
  return file.value as BlankPacket;
}

function shape(value: unknown, keys: string[], where: string): asserts value is Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !isDeepStrictEqual(Object.keys(value).sort(),keys.sort())) {
    throw new Error(where + ': unexpected or missing fields');
  }
}
function nonblank(value: unknown, max: number, where: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(where + ': nonblank text required');
  return value.trim();
}
function timestamp(value: unknown, now: number) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== (value.includes('.') ? value : value.slice(0,-1) + '.000Z')
    || Date.parse(value) > now) throw new Error('Expected a valid nonfuture UTC timestamp');
  return new Date(value).toISOString();
}

function validateLabels(value: unknown, item: PacketCase): Labels {
  const id = item.id;
  if (!value) throw new Error(id + ': review is incomplete');
  shape(value,['acceptable','rationale','openQuestions'],id);
  if (!Array.isArray(value.acceptable) || !value.acceptable.length || value.acceptable.length > 32) throw new Error(id + ': list acceptable paths');
  const seen = new Set<string>();
  const acceptable = value.acceptable.map((path: unknown) => {
    shape(path,['outcome','sources'],id);
    const outcome = outcomes.find(o => o === path.outcome);
    if (!outcome || !Array.isArray(path.sources) || !path.sources.length || new Set(path.sources).size !== path.sources.length
      || !path.sources.every(s => typeof s === 'string' && Object.hasOwn(item.observations,s))) throw new Error(id + ': invalid outcome or evidence sources');
    const sources = [...path.sources].sort() as Tool[];
    const key = JSON.stringify([outcome,sources]);
    if (seen.has(key)) throw new Error(id + ': duplicate acceptable path');
    seen.add(key);
    return {outcome,sources};
  });
  if (!Array.isArray(value.openQuestions) || value.openQuestions.length > 32) throw new Error(id + ': invalid open questions');
  return { acceptable, rationale: nonblank(value.rationale,2000,id + ' rationale'),
    openQuestions: value.openQuestions.map(q => nonblank(q,1000,id + ' open question')) };
}

export async function validatePaymentReview(value: unknown, now = Date.now()) {
  const blank = await paymentReviewPacket();
  shape(value,['schemaVersion','dataset','reviewer','cases'],'form');
  if (value.schemaVersion !== blank.schemaVersion || value.dataset !== blank.dataset || !Array.isArray(value.cases)
    || value.cases.length !== blank.cases.length) throw new Error('Expected the original 12-case payment investigation packet');
  const rows = new Map<string,Labels>();
  for (const entry of value.cases) {
    shape(entry,['id','incident','observations','review'],'case');
    const item = blank.cases.find(row => row.id === entry.id);
    if (!item || rows.has(item.id) || item.incident !== entry.incident || !isDeepStrictEqual(entry.observations,item.observations)) {
      throw new Error('Unknown, duplicated or modified case: ' + String(entry.id));
    }
    rows.set(item.id,validateLabels(entry.review,item));
  }
  shape(value.reviewer,['pseudonym','relationship','completedAt','usedModelAssistance','sawPriorResults'],'reviewer');
  const {pseudonym,relationship,completedAt,usedModelAssistance,sawPriorResults} = value.reviewer;
  if (typeof pseudonym !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(pseudonym)
    || typeof relationship !== 'string' || !['external-declared','author-declared','simulation'].includes(relationship)
    || typeof usedModelAssistance !== 'boolean' || typeof sawPriorResults !== 'boolean') throw new Error('Incomplete reviewer declaration');
  const reviewer = {pseudonym,relationship,completedAt:timestamp(completedAt,now),usedModelAssistance,sawPriorResults};
  return {dataset:blank.dataset, packetSha256:packetDigest, reviewer, cases:blank.cases.map(item => ({id:item.id,review:rows.get(item.id)!}))};
}

async function frozenLabels(review: Awaited<ReturnType<typeof readBoundedReview>>, frozenAt: string, now: number) {
  const validated = await validatePaymentReview(review.value,now);
  if (validated.reviewer.relationship !== 'external-declared' || validated.reviewer.usedModelAssistance || validated.reviewer.sawPriorResults) {
    throw new Error('Formal freeze requires a completed, self-declared external, unassisted and blinded human review');
  }
  if (Date.parse(timestamp(frozenAt,now)) < Date.parse(validated.reviewer.completedAt)) throw new Error('Freeze predates review completion');
  return {schemaVersion:1,status:'labels-frozen',frozenAt,reviewFileSha256:review.digest,
    labelsSha256:digest(JSON.stringify(validated)),...validated};
}

export async function freezePaymentReview(reviewPath: string, now = Date.now()) {
  return frozenLabels(await readBoundedReview(reviewPath),new Date(now).toISOString(),now);
}

async function packetCases(labels: Awaited<ReturnType<typeof validatePaymentReview>>['cases']) {
  const blank = await paymentReviewPacket();
  return blank.cases.map((row,index) => evaluationCase(row,labels[index]!.review));
}

export async function loadSimulatedPaymentReview(path: string) {
  const file = await readBoundedReview(path);
  const review = await validatePaymentReview(file.value);
  if (review.reviewer.relationship !== 'simulation') throw new Error('Simulated evaluation requires explicitly simulated labels');
  return {cases:await packetCases(review.cases), provenance:{dataset:review.dataset,packetSha256:packetDigest,
    reviewFileSha256:file.digest,labelsSha256:digest(JSON.stringify(review)),labelSource:'simulated-reference-labels',
    formalScore:false,identityVerified:false,blindingVerified:false}};
}

export async function loadFrozenPaymentReview(reviewPath: string, frozenPath: string) {
  const [review,frozen] = await Promise.all([readBoundedReview(reviewPath),readBoundedReview(frozenPath)]);
  const artifact = frozen.value as { frozenAt?: string } | null;
  if (typeof artifact?.frozenAt !== 'string') throw new Error('Expected a frozen payment investigation label file');
  const expected = await frozenLabels(review,artifact.frozenAt,Date.now());
  if (!isDeepStrictEqual(expected,frozen.value)) throw new Error('Frozen labels differ from the original review or packet');
  return { cases:await packetCases(expected.cases), provenance: {dataset:expected.dataset,packetSha256:packetDigest,reviewFileSha256:review.digest,
    frozenFileSha256:frozen.digest,labelsSha256:expected.labelsSha256,frozenAt:expected.frozenAt,
    labelSource:'external-human-self-declared',identityVerified:false,blindingVerified:false} };
}

function observation<T extends Tool>(row: PacketCase, tool: T): Observation<T> {
  const entry = row.observations[tool]!;
  const source = {subject:entry.status === 'wrong-subject' ? 'foreign' : row.id,
    revision:entry.status === 'stale' ? 'old' : 'v1',sourceRef:'review:' + row.id + ':' + tool};
  if (entry.status === 'ok') return {...source,status:'ok',data:entry.data};
  return {...source,status:entry.status === 'missing' ? 'missing' : 'unavailable'};
}

function evaluationCase(row: PacketCase, labels: Labels): InvestigationCase {
  const tools = Object.keys(row.observations) as Tool[];
  return {id:row.id,input:{incident:row.incident,subject:row.id,revision:'v1'},
    responses:Object.fromEntries(tools.map(tool => [tool,observation(row,tool)])),
    references:labels.acceptable.map(({outcome,sources}) => ({outcome,
      witnesses:sources.map(tool => ({tool,status:row.observations[tool]!.status}))}))};
}
