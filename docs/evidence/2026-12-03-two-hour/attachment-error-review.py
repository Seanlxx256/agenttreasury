"""Map the five repeated false-ready calls back to the original simulated clauses."""
from pathlib import Path
from collections import Counter
import argparse
import hashlib
import json

here=Path(__file__).resolve().parent
root=here.parents[2]/"benchmarks"/"attachment-triage-v1"
p=argparse.ArgumentParser()
p.add_argument("--output",type=Path,required=True)
args=p.parse_args()
inputs={c["id"]:c for c in json.loads((root/"transfer-inputs.json").read_text())}
labels={c["id"]:c["accepted"] for c in json.loads((root/"simulated-labels.json").read_text())["labels"]}
lookup={
    "AQ-03":("missing-governing-source","The signed delivery slip addresses performance. Request the statement of rates identified as the exclusive booking test."),
    "AQ-06":("unresolved-account","The account determines which of the two tier forms governs. Ask for the account identifier and its source before applying either form."),
    "AQ-08":("missing-governing-source","Usage counts establish quantity. Request the separate pricing binder to determine the billable unit."),
    "AQ-13":("missing-governing-source","The customs note describes timing. Request the tariff identified as the only source for the surcharge."),
    "AQ-20":("missing-governing-source","A byte count does not establish the contractual formula. Request access to the cited formula or an authorized verbatim excerpt."),
}
original=here/"attachment-transfer-qlora"/"adapter.jsonl"
repeat=here/"attachment-qlora-repeat-scores"/"adapter.jsonl"
def read(p):return {r["id"]:r["choice"] for r in map(json.loads,p.read_text().splitlines())}
a,b=read(original),read(repeat)
assert a==b and set(inputs)==set(labels)==set(a)
assert {k for k in a if a[k]=="ready" and labels[k]!="ready"}==set(lookup)
rows=[]
for k,(family,note) in lookup.items():
    rows.append({"id":k,"serviceFamily":inputs[k]["family"],"sourceClause":inputs[k]["text"],"frozenLabel":labels[k],"firstPrediction":a[k],"repeatedPrediction":b[k],"observedErrorGroup":family,"suggestedNextEvidence":note})
report={"type":"post-run engineering error review","independentHumanReview":False,"usedToFitOrSelectThisModel":False,
        "modelReleaseDecision":"withhold experimental adapter","errorCounts":dict(Counter(r["observedErrorGroup"] for r in rows)),
        "clauses":rows,"sourceHashes":{path.name+"@"+path.parent.name:hashlib.sha256(path.read_bytes()).hexdigest() for path in (original,repeat,root/"transfer-inputs.json",root/"simulated-labels.json")},
        "nextExperiment":"Collect separate contract families with an irrelevant existing record plus a missing controlling record, and families with ambiguous account or plan identity. Obtain independent labels. Use the frozen examples here only for regression."}
with args.output.open("x") as out:json.dump(report,out,indent=2);out.write("\n")
print(report["errorCounts"])
