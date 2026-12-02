# Payment investigation evaluation

The first stage of the investigation roadmap adds a versioned offline protocol
for evaluating payment incident handling. The rules baseline and optional model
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
| Result | Proposed outcome match, supported proposals, accepted outcomes and blocked outcomes |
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

## Compare with a local model

```sh
npm run eval:payment-investigation -- --model qwen2.5:3b --output /tmp/payment-investigation-comparison.json
```

Start Ollama and use an already installed local model. The evaluator checks the
model digest and server version before and after the run. It also checks the
evaluation source and build hashes. The two methods run serially on the same
cases with the same tool and read limits. Each model decision receives only the
incident type, available tools, remaining read budget and normalized observations
returned so far. The executor validates the model's choices and citations before
reading or finishing. Format, transport and deadline failures remain failed
attempts. Rules never substitute for a failed model result.

Model runs also write a `.jsonl` sidecar containing the manifest and each
completed attempt, synced as the run proceeds. Both output paths must be fresh.
If execution aborts or the identity check fails, a partial journal can still
be inspected. Use the completed JSON report for comparison. The exit status
gates accepted, supported rule recommendations. Model quality is reported separately.
End-to-end timings include local inference, model loading when applicable and
in-memory fixture reads.

## First model comparison

The [captured Qwen 2.5 3B run](evidence/payment-investigation-phase2-qwen3b.json)
records one attempt per method per case.

| Measure | Rules | Qwen 2.5 3B |
| --- | ---: | ---: |
| Correct outcome | 15/15 | 5/15 |
| Supported success | 15/15 | 4/15 |
| Reads | 18 | 20 |
| Unfinished attempts | 0 | 0 |

The model selected `review-failed-payment` 11 times. Only one selection was
supported by the corresponding case. It also cited two unavailable sources
together in the missing-delivery case, where the reference accepts either
source individually. The model completed every attempt, so the main issue
was selecting and supporting the right recommendation. This is an exploratory
comparison on author-labeled fixtures.

## Verify recommendations against evidence

Protocol v2 checks the substance of a completed proposal after validating its
shape and citation IDs. The verifier sees only the collected observations.
It has no access to the case reference outcomes or unread fixture responses.
The trace preserves the proposal in the decision event and records the verdict
in a separate verification event. The `acceptedRecommendation` field remains
null when a proposal is blocked. The evaluator scores what the policy proposed
and separately counts what the executor accepted. It makes no extra model call
and supplies no substitute recommendation after a block.

| Proposed outcome | Required support |
| --- | --- |
| Wait or review a failed payment | A current Gateway record with the corresponding pending or failed state |
| Retrieve the original result or contact the merchant | A current confirmed charge and a current delivery record showing whether the result was stored |
| Records agree or review a conflict | The corresponding recipient, amount, refund linkage and amount, or balance comparison |
| Review missing evidence | A cited evidence gap that prevents the investigation from reaching a supported outcome |

A known pending or failed payment state takes precedence over a delivery gap
that is irrelevant to that state. A valid decision may cite one or more
observed gaps for the same unresolved question. The development references
include each sufficient citation set explicitly. A stale or foreign record
is a gap. Its discarded payload cannot support a claim about the payment.
The verifier checks the normalized fixture observations. It does not certify
provider truth, live freshness, financial settlement or authority to act.

The verifier was applied to the exact structured proposals and observations
in the archived Qwen run. It blocked all 10 proposals with an incorrect
outcome and accepted the other five. One of those five cites both observed
gaps, which the v2 references now explicitly accept. The archived 4/15
supported-success result remains a v1 result. This replay measures the
verification behavior on known cases without a new model inference.

```sh
npm run build
node --test dist/test/payment-investigation-verification.test.js
```

The [reviewer packet](../benchmarks/payment-investigation-review-v1/README.md)
provides 12 separately prepared synthetic cases with blank annotations.
Independent labels and evaluation on those cases are pending. The finance
investigation continues to use its guarded checklist and checkpoints.
