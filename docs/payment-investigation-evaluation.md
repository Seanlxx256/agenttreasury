# Payment investigation evaluation

The first stage of the investigation roadmap adds a versioned offline protocol
for evaluating payment incident handling. The rules baseline and future model
policies can use the same inputs, executor, limits and scorer. The existing
finance API and historical evaluation entry points use their original protocols.

## Case design

The development set contains 15 synthetic cases across six incident types.
They cover payment timeout, missing delivery, recipient mismatch, amount
mismatch, disputed refund and balance discrepancy. Some cases share the same
initial input but have different tool responses. For example, a timeout can
lead to waiting, retrieving the original delivery or checking missing evidence.
The policy sees only the initial input and records it has already retrieved.
The replay adapter owns the hidden responses and the scorer owns the references.

Each reference specifies an advisory outcome and one sufficient set of evidence.
Multiple references may describe acceptable ways to handle a case. The scorer
allows different tool orders. A matching outcome with an unread or unrelated
citation cannot earn supported success. A missing, stale, unavailable or
wrong-purchase record can support a recommendation to review missing evidence.
It cannot support a claim that funds moved. The executor drops stale and foreign
payloads and projects accepted tool records onto the fields defined by the protocol.

The case authors also wrote the rule policy. These fixtures are for development
and evaluator verification. A later comparison needs independently reviewed
cases and a test split kept separate from prompt development and training.

## Trace and scoring

Each trace records the protocol, initial scope and revision, offered tools,
accepted decisions or rejection codes, read results with evidence IDs and
source references, and timing. Model adapters can add input and output token
counts. Missing usage stays null. Decisions can select an offered read or finish
with an advisory outcome and visible citations. Tools receive their targets from
the replay adapter. The executor allows at most three distinct reads. Deadline
expiration aborts the signal passed to the adapter, which must honor cancellation
to stop the underlying work. A read timeout becomes an evidence gap and a policy
timeout ends the attempt.

| Layer | Checks |
| --- | --- |
| Result | Outcome match, supported success and outcomes without a matching evidence set |
| Process | Read count, extra reads beyond the cited sufficient set, premature finish and rejected decisions |
| Reliability | Terminal status, unusable reads, timeout, read errors, invalid records and elapsed time |

The trace and score retain unsuccessful attempts. A correctly escalated tool
failure counts as a supported result if the reference permits it. It still
appears as a fault in the reliability score. Timing is measured on local replay,
so a run gives no estimate of provider or operator latency.

## Run the rules baseline

```sh
npm run eval:payment-investigation -- --output /tmp/payment-investigation-rules.json
```

Use a fresh output path. The CLI writes a JSON report with all traces and
scores, source and compiled-file hashes, the dataset hash and the Node version.
It exits nonzero if any case fails the supported-success gate. This command
runs only the rules policy against in-memory fixtures.

For the next phase, an experimental planner can implement the `Policy`
interface and run the same comparison. The existing finance investigation
continues to use its own guarded evidence collection and checkpoints.
