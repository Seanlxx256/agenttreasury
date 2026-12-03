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

## Review, freeze and compare the 12-case packet

When two external reviewers are available, ask them to work independently on separate copies of the blank packet. The coordinator can compare the returned files before adjudication. The report shows all common and reviewer-only paths, distinguishes different dispositions from the same disposition supported by different observations, and retains both explanations and file fingerprints. Discuss disagreements and retain a separately attributable final review before freezing labels. An agreement report has no scoring authority. A single eligible return can still follow the existing process.

```sh
npm run review:payment-investigation -- compare --review first-return.json --second second-return.json --output adjudication-queue.json
```

The separate `--simulated` option takes two explicitly simulated forms for a rehearsal. The independent comparison refuses them. See the [recorded mechanical example](evidence/2026-12-03-four-hour/213-simulated-agreement.json).

The [reviewer packet](../benchmarks/payment-investigation-review-v1/README.md)
contains PI-01 through PI-12, two synthetic cases in each incident category.
Prepare a self-contained HTML file and give it to a reviewer who did not develop
the system. It includes the observations, outcome definitions and draft/resume
controls. Keep the evaluator, prior results and model prompts out of the handoff.

```sh
npm run review:payment-investigation -- prepare --output payment-review.html
```

The reviewer returns `payment-review-completed.json`. Validate and freeze it
before running the formal comparison. Keep the original returned
file together with its frozen artifact. The freeze checks input identity,
case coverage, evidence names, alternatives and reviewer declarations. It
preserves the judgments, rationale and open questions, including disagreements
with the rules. Reviewer identity, independence and blinding are self-declared.

```sh
npm run review:payment-investigation -- validate --review payment-review-completed.json
npm run review:payment-investigation -- freeze --review payment-review-completed.json --output payment-labels-frozen.json
npm run eval:payment-investigation -- --review payment-review-completed.json --frozen payment-labels-frozen.json --model qwen2.5:3b --output payment-comparison.json
```

The first planned comparison uses the installed local Qwen2.5 3B model, one
attempt per method per case, the same offered tools, observations, executor,
verification gate and read limit. Labels and reviewer text go only to the
scorer. Input, review and frozen artifact digests bind the run to one version.
The runner captures model identity, options and code hashes before inference
and checks for drift before reporting. Use fresh output paths. The JSONL
journal records attempts as they complete. Only a complete JSON report with
both methods covers all 12 paired cases.

| Measure | Interpretation |
| --- | --- |
| Primary: accepted and supported / 12 | The executor accepted the proposal and its outcome and exact cited source set match one reviewer-approved path. Every case remains in the denominator. |
| Outcome and evidence | Report raw correct outcomes and exact supported proposals separately. Citation precision counts cited sources matching the best single acceptable path for the proposed outcome, divided by all citations in valid final proposals. No citations yields a null precision. A high precision can coexist with a missing required source. |
| Reliability and cost | Report blocked recommendations, unfinished attempts, tool reads, model calls, input/output tokens, missing usage and local replay latency. |
| Paired result | List the case IDs and counts where both methods succeeded, only rules succeeded, only the model succeeded, or neither succeeded on the primary measure. |

This small packet supports case-by-case error analysis. It does not estimate
production accuracy, operator time savings or dollar savings. Subsequent
prompt or policy changes informed by these cases need a fresh holdout for
another independent comparison.

## Simulated-label rehearsal on PI-01 through PI-12

The [simulated labels](evidence/payment-investigation-phase6-simulated-labels.json)
were written by the coding assistant from the packet observations and project
rubric before either method ran. They use one minimal source set per case and
reflect the same payment semantics used by the rules. The original packet
still contains 12 blank reviews. Keep these labels and results out of the
reviewer handoff. The formal comparison awaits an unexposed human reviewer.

Both methods investigated all 12 cases once. The model ran locally with
Ollama 0.40.16. The [paired report](evidence/payment-investigation-phase6-simulated-qwen3b.json)
contains the model digest, settings, label digest and scored traces. The
[attempt journal](evidence/payment-investigation-phase6-simulated-qwen3b.json.jsonl)
records both attempts on every case.

| Simulated measure | Rules | Qwen2.5 3B Agent |
| --- | ---: | ---: |
| Correct proposed outcome | 12/12 | 2/12 |
| Accepted with the simulated evidence set | 12/12 | 2/12 |
| Matched / cited sources | 12/12 | 2/12 |
| Proposals blocked by the verifier | 0 | 10 |
| Evidence reads | 15 | 14 |
| Local median case latency | 0.18 ms | 1.69 s |

Both passed PI-04 (documented failure) and PI-11 (opposite signed balance
deltas). Rules alone passed the other ten. The Agent proposed failed-payment
review on 11 cases. Six of those had a missing, inaccessible, stale or
wrong-purchase source as the reference reason for seeking more evidence. On
PI-03 it stopped after the delivery read, before inspecting Gateway's pending
record. On PI-05 it read a matching recipient pair but proposed a failed
payment anyway. The verifier blocked all ten proposals that disagreed with
the simulated labels. The model made 26 decision calls using 7,339 input and
609 output tokens in total. Timings include local inference and in-memory
source reads.

```sh
npm run eval:payment-investigation -- --simulated-review docs/evidence/payment-investigation-phase6-simulated-labels.json --model qwen2.5:3b --output /tmp/payment-simulation-new.json
```

Simulated comparisons require a review explicitly declared as a simulation.
The report and journal carry `evaluationMode: simulated-labels`. The human
label freeze rejects this file. Keep the evaluated prompt and rules fixed for
the planned human-label comparison on the same cases.

### Known-case regression after the first simulated run

We used the 15 development fixtures to try a shorter investigation prompt and
an evidence-dependent response schema. The prompt alone passed 8/15. With
the schema it passed 10/15. Adding an extra incident-specific question
lowered that result to 9/15, so we kept the shorter prompt. We then locked
the candidates and ran each once on the original 12 simulated cases using
the same Qwen2.5 3B weights, settings, executor, read budget and labels.

| Measure on the same 12 simulated cases | Rules | Original Agent | Revised prompt | Revised prompt + schema |
| --- | ---: | ---: | ---: | ---: |
| Correct outcome | 12 | 2 | 8 | 11 |
| Accepted with supporting citations | 12 | 2 | 8 | 10 |
| Failed-payment claim without a failed Gateway record | 0 | 10 | 3 | 0 |
| Stopped before reading required evidence | 0 | 1 | 0 | 0 |
| Matched / cited sources | 12/12 | 2/12 | 8/12 | 11/13 |
| Evidence reads | 15 | 14 | 16 | 16 |

The schema checks what evidence has arrived. A payment case needs a Gateway
read before it can finish. Only a current failed Gateway record enables a
failure recommendation. The schema left just one possible terminal outcome
in eight cases. The model still chose its citations. In the four comparison
cases with two possible outcomes it chose correctly three times.

Two proposals were blocked. On PI-03 the Agent read the pending Gateway
record and correctly recommended waiting, but also cited a delivery receipt
that could not establish the payment state. On PI-10 it flagged a conflict
even though both refund linkage and amount matched. The candidate used
28 model calls and had a median case latency of 1.77 seconds. Rules passed
all 12 cases in the same run with a median latency of 0.19 milliseconds.

The [prompt-only report](evidence/payment-investigation-simulated-prompt-v1.json)
and [constrained report](evidence/payment-investigation-simulated-guided-v1.json)
contain every attempt. Each has a matching JSONL journal. Results use
assistant-written labels on cases whose prior errors informed this work.
They measure regression on known cases. The original policy remains the
default for work items and the planned blinded comparison. Evaluating either
candidate independently requires a new packet.

```sh
npm run eval:payment-investigation -- --model qwen2.5:3b --variant guided-prompt-v1 --simulated-review docs/evidence/payment-investigation-phase6-simulated-labels.json --output /tmp/payment-prompt-run.json
npm run eval:payment-investigation -- --model qwen2.5:3b --variant guided-schema-v1 --simulated-review docs/evidence/payment-investigation-phase6-simulated-labels.json --output /tmp/payment-schema-run.json
```
