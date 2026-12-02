import type { InvestigationInput, Observation, Reference, Tool, ToolData } from './payment-investigation-protocol.js';

export type InvestigationCase = {
  id: string;
  input: InvestigationInput;
  responses: { [T in Tool]?: Observation<T> };
  references: Reference[];
};

const subject = 'synthetic-purchase', revision = 'revision-2';
const source = (tool: Tool) => ({ subject, revision, sourceRef: `fixture:${tool}` });
const observed = <T extends Tool>(tool: T, data: ToolData[T]): Observation<T> => ({
  ...source(tool), status: 'ok', data,
});
const charged = observed('gateway', { state: 'charged' });
const stored = observed('delivery', { stored: true });
const ok = (...tools: Tool[]): Reference['witnesses'] => tools.map((tool) => ({ tool, status: 'ok' }));

// Synthetic development fixtures. Paired cases share exactly the same visible input.
export function investigationCases(): InvestigationCase[] {
  const definitions: Array<Omit<InvestigationCase, 'input'> & { incident: InvestigationInput['incident'] }> = [
    {
      id: 'timeout-pending', incident: 'payment-timeout',
      responses: { gateway: observed('gateway', { state: 'pending' }), delivery: stored },
      references: [{ outcome: 'wait-for-payment', witnesses: ok('gateway') }],
    },
    {
      id: 'timeout-charged', incident: 'payment-timeout', responses: { gateway: charged, delivery: stored },
      references: [{ outcome: 'retrieve-original-delivery', witnesses: ok('gateway', 'delivery') }],
    },
    {
      id: 'timeout-failed', incident: 'payment-timeout',
      responses: { gateway: observed('gateway', { state: 'failed' }), delivery: stored },
      references: [{ outcome: 'review-failed-payment', witnesses: ok('gateway') }],
    },
    {
      id: 'timeout-unavailable', incident: 'payment-timeout',
      responses: { gateway: { ...source('gateway'), status: 'unavailable' }, delivery: stored },
      references: [{ outcome: 'review-missing-evidence', witnesses: [{ tool: 'gateway', status: 'unavailable' }] }],
    },
    {
      id: 'delivery-retained', incident: 'missing-delivery', responses: { gateway: charged, delivery: stored },
      references: [{ outcome: 'retrieve-original-delivery', witnesses: ok('gateway', 'delivery') }],
    },
    {
      id: 'delivery-absent', incident: 'missing-delivery',
      responses: { gateway: charged, delivery: observed('delivery', { stored: false }) },
      references: [{ outcome: 'contact-merchant', witnesses: ok('delivery', 'gateway') }],
    },
    {
      id: 'delivery-sources-missing', incident: 'missing-delivery',
      responses: { gateway: { ...source('gateway'), status: 'unavailable' }, delivery: { ...source('delivery'), status: 'missing' } },
      references: [
        { outcome: 'review-missing-evidence', witnesses: [{ tool: 'gateway', status: 'unavailable' }] },
        { outcome: 'review-missing-evidence', witnesses: [{ tool: 'delivery', status: 'missing' }] },
        { outcome: 'review-missing-evidence', witnesses: [{ tool: 'gateway', status: 'unavailable' }, { tool: 'delivery', status: 'missing' }] },
      ],
    },
    {
      id: 'recipient-changed', incident: 'recipient-mismatch',
      responses: { authorization: observed('authorization', { authorizedRecipient: 'merchant-a', observedRecipient: 'merchant-b' }) },
      references: [{ outcome: 'review-conflict', witnesses: ok('authorization') }],
    },
    {
      id: 'recipient-wrong-purchase', incident: 'recipient-mismatch',
      responses: { authorization: { ...observed('authorization', { authorizedRecipient: 'merchant-a', observedRecipient: 'merchant-b' }),
        subject: 'other-purchase', sourceRef: 'foreign-record' } },
      references: [{ outcome: 'review-missing-evidence', witnesses: [{ tool: 'authorization', status: 'wrong-subject' }] }],
    },
    {
      id: 'amount-differs', incident: 'amount-mismatch',
      responses: { journal: observed('journal', { authorizedAmount: '1000', postedAmount: '2000' }) },
      references: [{ outcome: 'review-conflict', witnesses: ok('journal') }],
    },
    {
      id: 'amount-agrees', incident: 'amount-mismatch',
      responses: { journal: observed('journal', { authorizedAmount: '1000', postedAmount: '1000' }) },
      references: [{ outcome: 'records-agree', witnesses: ok('journal') }],
    },
    {
      id: 'refund-unlinked', incident: 'refund-disputed',
      responses: { refund: observed('refund', { linked: false, amountMatches: true }) },
      references: [{ outcome: 'review-conflict', witnesses: ok('refund') }],
    },
    {
      id: 'refund-stale', incident: 'refund-disputed',
      responses: { refund: { ...observed('refund', { linked: true, amountMatches: true }), revision: 'revision-1' } },
      references: [{ outcome: 'review-missing-evidence', witnesses: [{ tool: 'refund', status: 'stale' }] }],
    },
    {
      id: 'balance-gap', incident: 'balance-discrepancy',
      responses: { balance: observed('balance', { chainDelta: '-2000', ledgerDelta: '-1000' }) },
      references: [{ outcome: 'review-conflict', witnesses: ok('balance') }],
    },
    {
      id: 'balance-agrees', incident: 'balance-discrepancy',
      responses: { balance: observed('balance', { chainDelta: '-2000', ledgerDelta: '-2000' }) },
      references: [{ outcome: 'records-agree', witnesses: ok('balance') }],
    },
  ];
  return definitions.map(({ incident, ...sample }) => ({
    ...sample, input: { incident, subject, revision },
  }));
}
