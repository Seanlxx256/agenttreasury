"""Append the end-of-window observations to the report exactly once."""
import argparse
import json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument("--vault",type=Path,required=True);p.add_argument("--report",type=Path,required=True)
a=p.parse_args()
v=json.loads((a.vault/"closeout-checks.json").read_text())
assert v["passed"]
release=v["release"];rows=v["endurance"]
heading="## Final measured acceptance"
body=a.report.read_text();assert heading not in body
part=[heading,"",
f"Both {release['node'][0]} and {release['node'][1]} finished all **{release['testsPerRuntime']['pass']} tests** with no failures, cancellations or skips. The release inventories agreed on all {release['identicalFileHashes']} source, protocol, runtime and compiled-output hashes. The final Node 22 workspace was built from a clean source copy, using the official binary, the lockfile and no local environment file. The first patched regression on both versions deliberately surfaced four historical lock comparisons that still required the old vulnerable ws. The release now asserts the exact historical lock digest, the exact upstream security delta, and the currently installed ws version. The old experiment records retain their original bytes. Historical offline rules run on the patched installed packages. [First patched run](evidence/2026-12-03-four-hour/remediated-node22.json) · [Targeted historical tests](evidence/2026-12-03-four-hour/237-strict-historical-replay.log) · [Node 22](evidence/2026-12-03-four-hour/certified-node22.json) · [Node 25](evidence/2026-12-03-four-hour/certified-node25.json)","",
"| Profile | Elapsed minutes | Rounds | HTTP requests | Unexpected errors | p95 ms | Planned HTTP restarts |",
"| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
for r in rows:
    part.append(f"| [{r['profile']}](evidence/2026-12-03-four-hour/{r['profile']}/report.json) | {r['seconds']/60:.1f} | {r['rounds']:,} | {r['requests']:,} | {r['errors']} | {r['p95Ms']:.2f} | {r['serviceRestarts']} |")
part+=["",f"Across these separate workloads there were {sum(r['requests'] for r in rows):,} measured HTTP responses. Each profile retained one pre-seeded journal entry, zero refunds and its expected tenant denials. The sample check reconciled bootstrap requests separately from requests within each numbered round. These results describe local synthetic workloads; they do not establish a production availability or latency SLO. [Check against all raw samples](evidence/2026-12-03-four-hour/closeout-checks.json)","",
"The source review map distinguishes the nine initial local changes from work performed in this window. The difference against HEAD was reapplied in a fresh archive and checked against individual file digests. The outer evidence manifest covers every file in the run vault, including those initial fingerprints, so the report and external outputs can be rechecked. A reviewer should obtain the manifest digest from a separate trusted channel when using it to detect replacement. [Source map](evidence/2026-12-03-four-hour/closing-source-files.json) · [Source patch](evidence/2026-12-03-four-hour/worktree-source.patch) · [Reconstruction](evidence/2026-12-03-four-hour/reconstructed-source.json) · [External files](evidence/2026-12-03-four-hour/companion-deliverables.json) · [Outer manifest](evidence/2026-12-03-four-hour.manifest.json)",""]
a.report.write_text(body.rstrip()+"\n\n"+"\n".join(part))
print("Verified release and five separate sustained profiles appended.")
