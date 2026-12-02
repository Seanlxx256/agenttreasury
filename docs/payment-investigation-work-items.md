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
history. **View source investigation** opens evidence from the exact run linked
when the item was created. In the platform console, **Open related purchase** links to the existing case packet,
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
Assignment selects a role queue. A review event records who acted separately
from which queue owns the item.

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

## Individual operators

Migration 044 adds personal bearer credentials for a single deployment's work
queue. A database administrator can provision an operator, replace their
permissions, rotate their token or revoke access. Use the same database as the
console. Export its `DATABASE_URL` before running these commands.

```sh
npm run build
npm run migrate
npm run --silent operator:work-items -- create alex operations read,open,follow-up,escalate
```

Create and rotate print the new secret once. Run them in a private terminal
or direct stdout to a secret store. PostgreSQL stores its SHA-256 digest.
Paste the token into the login field at `/finance`. The personal view opens the
work queue. Operators with `open` can enter the purchase ID and saved run ID
from an investigation handoff. Finance operators need an explicit `accept`
grant to complete a supported review. Personal tokens have no payment or
refund authority.

| Permission | Work item access |
| --- | --- |
| `read` | Required for every operator. Read items in both role queues within the operator's organization and their purchase evidence. |
| `collect-evidence` | Append a server-collected investigation for a purchase in this organization. Records the authenticated operator. |
| `open` | Open an item against a current saved investigation. |
| `follow-up` | Append a review note. |
| `assign` | Transfer an open item to the other role queue. |
| `escalate` | Escalate to the finance queue. |
| `accept` | Record a reviewed recommendation when the evidence and ownership checks pass. |

```sh
npm run --silent operator:work-items -- permissions alex read,follow-up
npm run --silent operator:work-items -- rotate alex
npm run --silent operator:work-items -- revoke alex
```

Each committed event stores the authenticated role and operator ID. The ID
survives token rotation and revocation. Historical and shared-role events
have a null operator ID. Personal writes recheck the credential and grant
under a row lock in the transaction that saves the event. Revocation or grant
removal committed during evidence collection prevents the pending write.

Existing shared finance and operations tokens retain their prior behavior by
default. To require individual attribution on **every new work item change**,
provision personal operators, set `WORK_ITEM_REQUIRE_NAMED_WRITES=true` on all
API instances and restart them. Shared tokens then have read access to the
work queue. This setting applies only to this workflow. Existing payment,
refund and other console routes use their own authorization. Personal tokens
use `wop_` followed by 43 base64url characters.

## Organization access

Migration 045 assigns existing agents, operators and work items to `legacy`.
Taskless historical purchases also belong to `legacy`. New Gateway purchases
inherit their agent's organization through the authorized task. Investigation
runs inherit from the purchase and work items from the run. Those ownership
links are fixed. Sharing a wallet or merchant does not grant shared access.

Provision each organization once and issue individual credentials. Operator
IDs are unique across the deployment. The final argument to `create` selects
the organization and defaults to `legacy` for existing provisioning commands.

```sh
npm run --silent operator:work-items -- create-org north
npm run --silent operator:work-items -- create north-alex operations read,collect-evidence,open,follow-up north
GATEWAY_ORGANIZATION_ID=north npm run --silent seed -- --gateway
```

The seed command uses the existing Gateway testnet seed configuration and
creates a new agent and task. In the personal console, **Collect purchase
evidence** takes a purchase request ID. The saved run can then be handed to a
reviewer or used to open a work item. Collecting uses local records and writes
an attributed investigation report. The operator sees the purchase's Gateway,
delivery and journal checks with source references. The internal report can
also contain wallet-wide balance and batch data. The organization view omits
that material, including copies nested in the planner or tool output.

The evidence API accepts `POST /finance/operations/payment-work-items/purchases/:id/evidence`
with an empty JSON object to collect, and `GET` on the same path with
`/:runId` appended to read a saved run. Clients cannot select an organization
in either request. The queue, item history, evidence by item or by run, and
all item transitions use the organization from the authenticated identity.
Unknown and out-of-organization IDs produce the same 404 for an otherwise
authorized operation. Run contents are append-only through these APIs.

**Deployment boundary.** Run the tenant-facing API with `FINANCE_APPROVAL_TOKEN`
and `GATEWAY_OPERATIONS_TOKEN` unset. Individual credentials work in this
configuration. Existing shared credentials are installation-wide administrative
secrets on a separately configured platform instance. Its legacy finance,
checkpoint, and wallet reconciliation endpoints have deployment-wide access.
Keep this instance internal. On work item routes, shared credentials map to
`legacy`. Once a second organization exists, even the legacy work item view
returns only purchase-level evidence.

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
