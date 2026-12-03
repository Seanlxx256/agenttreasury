import { evidenceDigest } from './gateway-balance-evidence.js';
import { PaymentError } from './payments.js';

type Holder = { holderId: string; shares: string; recipient: string; sourceRef: string };
type Transfer = { holderId?: string; txHash: string; logIndex: number; recipient: string; amount: string; sourceRef: string };
export type DistributionInput = {
  mode: 'simulated'; reference: string; recordDate: string; poolUnits: string; asset: 'USDC'; network: 'arcTestnet';
  holders: Holder[]; transfers: Transfer[];
};
const textOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const logKey = (t: Transfer) => t.txHash + ':' + t.logIndex;

export function reconcileDistribution(input: DistributionInput) {
  const holders = input.holders.map(h => ({ ...h, recipient: h.recipient.toLowerCase() })).sort((a,b) => textOrder(a.holderId,b.holderId));
  if (!holders.length || new Set(holders.map(h => h.holderId)).size !== holders.length || holders.some(h => BigInt(h.shares) <= 0n)) {
    throw new PaymentError(422, 'DISTRIBUTION_INVALID_HOLDERS');
  }
  const transfers = input.transfers.map(t => ({...t, txHash:t.txHash.toLowerCase(), recipient:t.recipient.toLowerCase()}))
    .sort((a,b) => textOrder(logKey(a),logKey(b)) || textOrder(evidenceDigest(a),evidenceDigest(b)));
  const source = {...input, holders, transfers};
  const totalShares = holders.reduce((sum,h) => sum + BigInt(h.shares), 0n), pool = BigInt(input.poolUnits);
  const shares = holders.map(h => {
    const numerator = pool * BigInt(h.shares);
    return {holder:h, expected:numerator/totalShares, remainder:numerator%totalShares,received:0n,logs:[] as string[]};
  });
  const ranked = [...shares].sort((a,b) => a.remainder === b.remainder ? textOrder(a.holder.holderId,b.holder.holderId) : a.remainder > b.remainder ? -1 : 1);
  const leftovers = pool - ranked.reduce((sum,h) => sum + h.expected,0n);
  for (let i=0; i<Number(leftovers); i++) ranked[i]!.expected++;
  const byId = new Map(shares.map(s => [s.holder.holderId,s]));
  const byAddress = new Map<string, typeof shares>();
  for (const s of shares) {
    const list = byAddress.get(s.holder.recipient) ?? [];
    list.push(s); byAddress.set(s.holder.recipient,list);
  }
  const grouped = new Map<string,Transfer[]>();
  for (const t of transfers) {
    const key=logKey(t), list=grouped.get(key) ?? [];
    list.push(t); grouped.set(key,list);
  }
  let observed=0n, unattributed=0n, misdirected=0n, conflicts=0, duplicateRecords=0;
  const observations = [...grouped].map(([key, rows]) => {
    const first=rows[0]!, variants=new Set(rows.map(t => JSON.stringify([t.holderId ?? null,t.recipient,t.amount])));
    const refs=[...new Set(rows.map(t => t.sourceRef))].sort(textOrder);
    if (variants.size>1) { conflicts++; return {key,status:'conflicting-log',sourceRefs:refs,records:rows}; }
    duplicateRecords += rows.length-1;
    const amount=BigInt(first.amount); observed+=amount;
    const mapped=byAddress.get(first.recipient);
    const owner=first.holderId ? byId.get(first.holderId) : mapped?.length===1 ? mapped[0] : undefined;
    if (!owner) { unattributed+=amount; return {key,status:'unattributed',sourceRefs:refs,record:first}; }
    if (owner.holder.recipient!==first.recipient) { misdirected+=amount; return {key,status:'recipient-mismatch',holderId:owner.holder.holderId,sourceRefs:refs,record:first}; }
    owner.received+=amount;owner.logs.push(key);
    return {key,status:'attributed',holderId:owner.holder.holderId,sourceRefs:refs,record:first};
  });
  const rows=shares.map(s => ({
    holderId:s.holder.holderId, recipient:s.holder.recipient, sourceRef:s.holder.sourceRef, shares:s.holder.shares, logKeys:s.logs,
    expected:String(s.expected), observed:String(s.received), difference:String(s.received-s.expected),
    status:s.received===s.expected?'matched':!s.logs.length?'missing-evidence':s.received<s.expected?'underpaid':'overpaid'
  }));
  return {source,sourceDigest:evidenceDigest(source),report:{
    version:'distribution-largest-remainder-v1', mode:input.mode,network:input.network,asset:input.asset,reference:input.reference,recordDate:input.recordDate,
    totals:{poolUnits:input.poolUnits,shares:String(totalShares),expected:String(shares.reduce((sum,s)=>sum+s.expected,0n)),observed:String(observed),
      attributed:String(observed-unattributed-misdirected),unattributed:String(unattributed),recipientMismatch:String(misdirected),
      disputedLogKeys:conflicts,duplicateRecords,holderExceptions:rows.filter(r=>r.status!=='matched').length},
    holders:rows,observations
  }};
}
