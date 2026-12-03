# Enterprise agent spending and supplier fee review

A buyer can pay for an API, receive one result and still receive an invoice for two attempts. Start a review by opening **Finance → Supplier billing**. The buyer's journal, the supplier's invoice and the agreed unit of service answer three different questions. An equal wallet balance cannot establish that the invoice is correct.

## Follow one disputed fee

1. A named finance operator records a versioned agreement and its effective date. Choose execution-based or successful-delivery pricing. For a conditional fee, include the relevant paragraphs. Optionally import the original UTF-8 document. The service checks each quote against the original bytes and rejects an ambiguous occurrence unless the designated byte offset resolves it.
2. A member of the same organization imports the supplier's statement and execution or delivery evidence. Use the original buyer request ID on each line. Money is an integer string in millionths of one USDC. Duplicate imports return the original review. A correction to the evidence requires the next revision and preserves earlier records.
3. Open an exception. The original usage, payment transfer, contract, delivery, known refunds and decision history are linked to the request. Open **Original billing agreement** to check the checksum and highlight the exact paragraph. Missing or partial evidence can establish a lower bound. The review displays the amount as unknown when the complete entitlement remains unclear.
4. Choose **Investigate with rules** or **Investigate with Agent**. Standard unit arithmetic uses the same deterministic check for both buttons. Conditional terms can use a local language model to choose the relevant paragraph and the next record. It receives the disputed text and available clauses. The backend retrieves records and binds the quote and citations. A fee amount under conditional terms remains a finance decision.
5. A merchant can be asked for a retry timeline, an issued credit memo, a delivery receipt, an execution roster or a missing agreement. The system prepares a draft. Staff decide what to send. Import buyer and merchant responses separately, then **Refresh evidence**. A shared source, missing party, conflicting time or wrong invoice line requires follow-up. Agreement between two imported statements establishes corroboration of those statements. It does not authenticate either party.
6. Escalate the line to finance. Assign a named owner, priority and UTC due time. Another operator can open **My cases**, return to the original review, page through its history and locate any underlying dispute or refund. Fee acceptance and case closure record a staff decision. The separate payment/refund workflow owns changes to money.

Examples of incoming documents are in [the retry timeline](examples/supplier-retry-timeline.json) and [the credit memo](examples/supplier-credit-memo.json). A complete 100-line usage example and the recorded outcomes are in [the browser trial](evidence/2026-12-03-four-hour/124-browser-fee-handoff/).

### When the supplier sends a corrected invoice

Open the current statement, select **Record a supplier correction**, choose the replacement JSON and explain the change. Keep the supplier, statement reference, billing period and agreement version the same. The system retains the old version and its receipts. The spending view uses the effective version once. A surviving open dispute creates a linked case on the new statement and preserves its priority, deadline and eligible assignee.

If the supplier drops a disputed request and the buyer has no corresponding record, the original case stays in **Open fee cases**. Open the effective revision, compare it with the original and select **Acknowledge the current correction** as a named finance operator. If the supplier bills the acknowledged withdrawal again, the effective statement receives a new linked case while the original acknowledgment remains available. If the request appears on a later revision, record the finance decision on that revision first. Acknowledging an omitted charge only closes the investigation. Payment and refund journal entries require their own evidence and approval. The upgrade preserves the earlier case history and reopens cases previously closed by this omission. [Observed upgrade from schema 75](evidence/2026-12-03-two-hour/withdrawn-upgrade-shipping/result.json)

### Which source to collect

For a dispute over a service plan, collect each party's dated plan and effective configuration. For a disputed rate, collect the provider's currency, price and final or provisional status. For a duplicate charge, collect the operation-key retention record that covers the original request. Use **Record a response to the inquiry** on a linked purchase. A correction can retain these request-specific sources. A credit memo applies to its own statement. Two submissions can disagree or come from the same source, in which case the amount remains open for review.

For an agreement that delegates a decision to an attachment, a finance operator may approve the original UTF-8 text under the referenced clause. Supply the operative quotation and refresh the review. Historical handoffs keep the text available when they were issued. If the model and the attachment indicate different sources, the investigation presents both interpretations. Finance can inspect the original quote and decide which evidence to obtain. [Before and after an attachment](evidence/2026-12-03-two-hour/operator-restore-01/attachment-result.json)

## Internal evidence handoff

Open a statement line and select the investigation that should accompany it. **Internal evidence handoff → Prepare evidence handoff** binds that one review, buyer request and optional finished investigation to the preparing operator. Choosing no investigation exports the captured records alone. **Download verified evidence file** produces JSON. The source system retains a receipt, so a colleague can request the same file after new evidence arrives. Each named organization member needs the relevant grant. Treat the export as internal billing evidence.

Obtain the receipt SHA-256 separately from the person creating the handoff. The following offline command checks that receipt, the source digests, original contract bytes, monetary arithmetic, citations and the recorded recommendation. It performs no network calls. Without an independently obtained receipt its result reports internal consistency only. The whole-invoice and whole-review hashes are parent references, as the file intentionally includes just one request.

```sh
npm run build
npm run verify:supplier-handoff -- --input supplier-handoff.json --expected-receipt "$RECEIPT_SHA256"
```

An archive process may instead use a dedicated PostgreSQL login. A database administrator provisions a login with no membership, business-table or schema-creation privileges and grants it `EXECUTE ON FUNCTION public.read_issued_supplier_handoff(text,bigint)`. Configure `HANDOFF_READER_DATABASE_URL` for this login and `HANDOFF_OPERATOR_TOKEN` for a separate, named person or expiring service in the intended organization. PostgreSQL validates that identity on every fetch. Credentials belong in the secret manager. The reader refuses a database owner, elevated login or login with business-table access. The normal application database account remains a separate deployment concern.

```sh
npm run read:supplier-handoff -- --id "$HANDOFF_ID" --expected-receipt "$RECEIPT_SHA256" --output downloaded-fee.json
```

## Spending, procurement and allocation

- **Company spending** reports gross payments, posted refunds and net cash for a half-open UTC period of up to 93 days. Select one accounting network. Arc Testnet is the default. The Arc filter reads existing database postings and makes no chain request. A later refund counts in its posting period. Conflicting refund-network evidence remains visible separately. Task delivery status is evaluated at the current time. Overlapping supplier invoices show their original full-period claim.
- Select a task or supplier to see individual cash entries, its original request, the service and the current delivery state. **Preview daily cap** replays observed gross authorizations by time and request ID. A row blocked by this historical simulation does not change a quota or wallet. Model results and aggregate spend never authorize a payment.
- **Supplier procurement** captures a page from the Circle Discovery API, selects a specific offer and stores delivery conditions. A second named finance user reviews the offer. A compatible approved offer can narrow the existing task grant. Current price, network, token, receiver and resource must still match. Revocation or expiry stops use of the binding. A directory listing alone grants no authority. [Circle Discovery API](https://developers.circle.com/agent-stack/agent-marketplace/discovery-api.md)
- **Distribution review** imports a fictional holder snapshot and transfer list. It recomputes allocation by largest remainder, then points out missing, duplicate, conflicting or wrong-recipient entries. The included [allocation example](examples/simulated-usdc-distribution.json) uses no real holdings and transfers no assets.

## Local acceptance

From the repository root, use Node 22 or newer and the locked npm dependencies. Each output path below must be new. The trials start disposable PostgreSQL clusters on loopback and generate their own credentials. The historical Arc replay and separate public directory snapshot identify their sources in their output.

```sh
npm ci
npm test
node scripts/enterprise-acceptance.mjs --output /tmp/enterprise-acceptance-01
node scripts/soak-supplier-billing.mjs --profile handoff --seconds 4800 --interval-ms 13000 --output /tmp/handoff-soak-01
node scripts/enterprise-online-backup.mjs --output /tmp/online-restore-01
```

The backup command requires PostgreSQL 18-compatible `pg_dump` and `pg_restore`. Supply their locations with `--pg-dump` and `--pg-restore` when outside PATH. It writes a private temporary archive, commits an application change while the dump is running, restores in a second cluster, then deletes the raw archive. The report includes table counts and hashes. Use the backup policy and retention storage of the deployment when handling real data.

To include an actual local model in the acceptance script, add `--model qwen2.5:7b` with the model already present in local Ollama. For browser checks also supply `--playwright-module` and `--browser-executable`. The local browser remains on loopback. The interactive service selects a conditional-fee model with `SUPPLIER_CONTRACT_MODEL` or `GATEWAY_WORK_ITEM_MODEL`. Interactive model requests share a two-slot limit and an eight-starts-per-minute organization limit. Historical synthetic results are [available alongside complete traces](evidence/2026-12-03-four-hour/117-conditional-stability/report.json).

## Preparing an operator trial

After assigning a dedicated development database, apply the project migrations and provision individual users using the existing admin CLI. User and service creation print a credential once. Use a private terminal and do not redirect that output to the repository. Example identifiers are local.

```sh
npm run migrate
npm run --silent operator:work-items -- create-org finance-pilot
npm run --silent operator:work-items -- create ops-pilot operations read,open,collect-evidence,follow-up,escalate finance-pilot
npm run --silent operator:work-items -- create reviewer-pilot finance read,open,collect-evidence,follow-up,escalate,accept,assign finance-pilot
```

The migration process reads `DATABASE_URL` from its environment. `WORK_ITEM_REQUIRE_NAMED_WRITES=true` makes the shared legacy work-item credentials read-only. Older finance endpoints retain their existing permissions. For automated collection, `create-service ID ORG read,collect-evidence FUTURE_UTC` creates a bounded service identity. `renew-service ID FUTURE_UTC` issues a replacement secret. Revocation applies to subsequent calls. The credential audit includes the actual database principal that made the change.

The [blank review form](evidence/2026-12-03-four-hour/45-external-review-form.html) is for an independent person to complete. Once returned, use the two commands below and then run the paired evaluation with both files. The separate [operator trial forms](evidence/2026-12-03-four-hour/37-operator-pilot/) collect time and edits for two assigned cohorts. Human time savings require real participants.

```sh
npm run review:payment-investigation -- validate --review returned-review.json
npm run review:payment-investigation -- freeze --review returned-review.json --output frozen-review.json
npm run eval:payment-investigation -- --review returned-review.json --frozen frozen-review.json --model qwen2.5:3b --variant witness-guided-v2 --output paired-human.json
```

## Audit a quantitative charge

Choose **Billing terms** to import [this character-meter agreement](examples/supplier-metered-terms.json). Each unit of money is one millionth of a USDC. Supported meter units are source Unicode code points, input tokens, compute milliseconds and egress bytes. Specify the price in atomic units, how many service units the price covers, and whether to round up, down or half up once per original request. A supplier's price may depend on other dimensions such as region, memory allocation, a minimum charge or a negotiated tier. Use a reviewed contract exception for terms outside this pricing model.

Use **Buyer or supplier quantity meter** for each source. Replace the example request UUID with the actual buyer request. Each charge key belongs to that original request. A new revision retains earlier observations. A complete empty export is evidence of zero. A missing export, partial coverage, a shared source, different units or unequal charge keys leaves the contractual amount unresolved. The facility accepts up to 1,000 current segments per party and request and up to 20,000 current segments for one metered or conditional review. Split the accounting period where necessary. Historical revisions do not consume the active segment allowance. [Example meter file](examples/supplier-quantity-reading.json)

In the browser trial both parties initially reported 1,050 code points. One reported 450 and 600 on two keys. The other reported 451 and 599. The system identified both keys and withheld a price. The supplier's second revision agreed with the buyer. At 7 atomic units per thousand, half up, 1,050 × 7 / 1,000 gives 7 atomic USDC. The invoice requested 8. Download the exact original review or the corrected review and obtain the selected receipt hash separately. Each is reproducible. [Observed case](evidence/2026-12-03-four-hour/149-enterprise-browser/quantity-trial.json)

## Run a source-specific investigation

The default conditional-fee planner can request an attempt timeline, delivery proof, an execution roster, a credit document or missing contractual terms. When approving terms, finance can set `investigationProfile` to `core`, `extended` or `rules-only`. Existing terms without a profile inherit the deployment setting `SUPPLIER_CONTRACT_EVIDENCE_PROFILE`. The extended rules and model can request a quantitative meter, an effective plan or service configuration, a provider's final price and currency, or a record showing whether the original operation key was retained. Operators can now record buyer and supplier copies of all four record types. The investigation compares plan validity at purchase, provisional or final price and currency, or the state of the same key at retry. Conflicting, missing or partial records retain an unresolved outcome. Files identify the party and submitter. A staff upload alone does not authenticate a supplier. The model only selects an allowed investigation question and paragraph. Generated drafts stay inside the console.

The extended model improved on some synthetic supplier cases and lost ground on an existing contract test. Compare results by workload before choosing it as a team default. The blind pilot has three arms: unaided review, a rule-generated draft, or a model-generated draft. Each person receives just one offline form and can export a partial session. Keep the cohort assignment map, model traces and reference forms with the study coordinator. Send only independent-review.html to a separate reviewer, who can select multiple paragraph/document pairs, explain them, export a draft and resume offline. Return the completed JSON to the coordinator. Drafts and practice runs cannot qualify as independent labels. The original blank JSON remains available for a reviewer using their own editor. Keep automated rehearsals and real participants in separate groups. [Study outcomes](evidence/2026-12-03-four-hour/152-source-routing/report.json) · [Neutral paragraph test](evidence/2026-12-03-four-hour/160-neutral-source-routing/report.json)

```sh
node scripts/source-routing-study.mjs --neutral-paragraphs --model qwen2.5:7b --output /tmp/neutral-fees-01
node scripts/supplier-operator-pilot.mjs prepare --comparison /tmp/neutral-fees-01 --output /tmp/supplier-pilot-01
node scripts/supplier-operator-pilot.mjs freeze --coordinator /tmp/supplier-pilot-01/coordinator.json --review returned-independent-review.json --output frozen-fee-labels.json
node scripts/supplier-operator-pilot.mjs analyze --coordinator /tmp/supplier-pilot-01/coordinator.json --session returned-A.json --review returned-independent-review.json --frozen frozen-fee-labels.json --output supplier-outcomes.json
```

## Reopen a recovered installation

A database restored to an earlier time may contain passwords or operator tokens that were subsequently retired. Route traffic away from the recovering cluster. Keep workers and direct database readers isolated. On a trusted current copy of the *same deployment*, capture a named-identity checkpoint using `IDENTITY_RECOVERY_DATABASE_URL` for the source. Store the resulting file independently of the backup and keep the printed SHA-256 in a separate trusted channel. A checkpoint captured before later identity changes cannot establish their status. Freeze identity changes during handover or take a newer checkpoint.

```sh
npm run --silent recovery:operator-identities -- capture --output current-directory.json
```

Point `IDENTITY_RECOVERY_DATABASE_URL` at the isolated restored database. Set `CUTOFF_UTC` to the actual earliest acceptable timestamp for the incident, in millisecond UTC form, and set `DIRECTORY_SHA256` from the trusted channel. The preview lists every named account the operation would disable and the reason. An administrator with the target cutover role decides whether to apply it. Applying only narrows access. It preserves a current revoked credential, refuses to restore a rotated credential and leaves users created after the recovery point unprovisioned. No signing keys or bearer tokens appear in the file. The file contains internal identity metadata and should remain private. A PostgreSQL restore of an earlier installation lacking the deployment lineage needs independent identity reprovisioning.

```sh
npm run --silent recovery:operator-identities -- preview --input current-directory.json --expected-sha256 "$DIRECTORY_SHA256" --not-before "$CUTOFF_UTC"
npm run --silent recovery:operator-identities -- apply --input current-directory.json --expected-sha256 "$DIRECTORY_SHA256" --not-before "$CUTOFF_UTC"
```

Set `OPERATOR_RECOVERY_REQUIRED_PIN` on the recovered HTTP service and both pilot workers to the same digest. With this optional cutover guard, liveness remains available. The API checks the latest applied checkpoint on each request and returns HTTP 503 for readiness and business traffic until they match. The settlement and balance workers check the same pin before each cycle. The isolated drill observed zero worker heartbeats and zero downstream RPC calls before admission. Verify a known revoked credential returns 401, the other organization receives 404, and a retained staff member receives their own record. Reconcile legacy shared tokens, other independent services, wallets and infrastructure secrets through their own cutover procedures. An older or foreign directory, a missing pin or an unacceptable timestamp cannot authorize the operation. [Physical recovery and cutover](evidence/2026-12-03-four-hour/164-pinned-http-restore/report.json)

```sh
node scripts/enterprise-point-in-time-restore.mjs --pg-bin /path/to/postgresql-18/bin --output /tmp/finance-wal-drill-01
```
