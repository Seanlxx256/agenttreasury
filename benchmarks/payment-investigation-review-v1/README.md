# Payment investigation reviewer packet

This packet contains 12 synthetic payment incidents prepared for external
review. Use the generated standalone HTML form, or this guide and `review.json`. Reviewers should
work without model output, prior scores or access to the evaluator. The packet
has no prefilled labels. Keep the original inputs unchanged and return a
separate copy with the reviewer and review fields filled in.

The incident name describes why a case was opened. It does not establish the
answer. Each observation belongs to the current purchase and revision only
when marked `ok`. A `missing` record was sought but was absent. `unavailable`
means the lookup could not be completed. `stale` means an earlier revision.
`wrong-subject` means the returned record belongs to another purchase.

For each case, record one or more acceptable recommendations and the smallest
sufficient set of source names for each. Use the source names in
`observations`, such as `gateway` or `delivery`, regardless of call order.
If more than one path is acceptable, record each one separately. Add a short
rationale and note any facts that remain unknown. If the case is ambiguous
under the available outcomes, record that in the rationale.

| Recommendation | Meaning |
| --- | --- |
| `wait-for-payment` | Continue checking an unresolved payment. |
| `review-failed-payment` | Inspect a documented failure before taking further action. |
| `retrieve-original-delivery` | Attempt to retrieve the original result without another purchase. |
| `contact-merchant` | Follow up with the merchant about an undelivered result. |
| `review-conflict` | Inspect a material disagreement between records. |
| `review-missing-evidence` | Seek a source or escalate the unresolved evidence gap. |
| `records-agree` | The named comparison agrees within the supplied evidence. |

All outcomes are advisory. Use the supplied data as recorded observations.
An amount match alone does not establish the linkage of a refund. A stored
delivery alone does not establish payment. Mark ambiguities rather than
supplying facts that do not appear in the packet.

In the HTML form, use **Save draft** before closing the tab. Resume by opening
the same HTML and selecting the saved JSON file. When all 12 cases are complete,
fill in the declaration and choose **Download completed review**. Return that
JSON file. The page works offline and does not submit anything automatically.

When filling in JSON manually, set `reviewer` to an object with `pseudonym`,
`relationship` (`external-declared`, `author-declared`, or `simulation`),
`completedAt` (UTC ISO timestamp), `usedModelAssistance` and
`sawPriorResults` (booleans). Replace each null `review` with an object
containing `acceptable` (array of `{outcome, sources}` entries),
`rationale` and `openQuestions` (array of strings).

The original packet stays blank. Each accepted path specifies an exact
sufficient source set. If a different source set would also justify the
action, add another path. Keep the reasons for ambiguity in the rationale.
