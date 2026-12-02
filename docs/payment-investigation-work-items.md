# Payment investigation work items

The finance console can turn a saved Gateway investigation into an operations
work item. Start with **Collect investigation evidence** on a purchase, then
choose the incident type and **Open payment work item**. Migration 043 adds
the work item and its versioned history. The balance reconciliation queue keeps
its existing scan-based workflow.

The initial purchase workflow covers payment timeout, missing delivery and
amount mismatch. It uses the request-bound snapshot already collected by the
server. A Gateway status must agree with the recorded budget and accounting
state. A charged record must also match the journal amount, transfer ID and
batch hash. The delivery check uses the stored presence of an original result.
An existing buyer delivery or failed delivery commitment stays in the dispute
workflow. Amount comparison uses the saved authorization and journal.
Missing or conflicting data stays visible as an evidence gap.

## Review and handoff

The **Payment investigation work items** queue lists active items by default.
Use the status filter to view reviewed items. A detail view shows the proposed
recommendation, the evidence verification verdict, source records and recent
history. **View source investigation** opens the exact report linked when the
item was created. **Open related purchase** links to the existing case packet,
merchant inquiry draft and dispute controls.

| Action | Effect |
| --- | --- |
| Record follow-up | Save a note and keep the item active. Use this when evidence is unavailable or a proposal was blocked. |
| Assign | Route an open item to the other role queue. |
| Escalate | Route to finance and shorten the review target to four hours if that is earlier. |
| Record reviewed recommendation | Mark the review of a supported recommendation complete after a local snapshot check. |

Items start in operations with a 24-hour review target. The console marks
overdue items. The targets are fixed application defaults. Escalation is visible
in the queue and does not send a notification. Finance-owned items can be
changed only by finance. Operations and finance can both read the queue.
These are shared role queues, with the authenticated role recorded on every
event. Personal assignments require individual operator identities.

Every change includes the displayed version and a note. Status, version and
history append commit together. A repeated open returns the existing item for
the same investigation run and incident. Concurrent attempts can compute a
proposal more than once, but only one work item and opening event are saved.
Accepted reviews record the recommendation as reviewed. They do not constitute
a payment, refund, budget release or resolution of a separate dispute.

The original trace is preserved. When relevant local records change, run a
fresh investigation to create a new work item. Local freshness is checked
before and after planning, on detail reads and before accepting a review.
It reflects the checked local snapshot at that point in time. It cannot
establish current provider or settlement state. The version check protects
work item edits independently of later payment observations.

## Planner choice

Rules are the default. With a local model already configured via
`GATEWAY_WORK_ITEM_MODEL`, an operator can explicitly select the experimental
model when opening an item. The planner receives normalized evidence and uses
the same verification gate as the offline evaluator. Blocked proposals and
model failures are retained for follow-up. The review action requires a
supported recommendation beyond a request for more evidence.

The integration test uses a disposable PostgreSQL database and the real API.
It covers concurrent opening, cross-purchase report rejection, finance handoff,
versioned history, evidence changes and preservation of financial records.
Its blocked-model path uses a scripted policy to exercise the workflow
deterministically. The console regression exercises the real form handlers.
