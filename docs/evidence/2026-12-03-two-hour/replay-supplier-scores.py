"""Recompute clause, document, citation and cost results from raw traces and the frozen simulated labels."""
import argparse
from collections import defaultdict
import hashlib
import json
from math import ceil
from pathlib import Path
from statistics import median

here = Path(__file__).resolve().parent
root = here.parents[2]
args = argparse.ArgumentParser()
args.add_argument("--output", type=Path)
options = args.parse_args()
result = {"labelSource":"project-authored simulation","humanParticipants":0,"humanMinutesSaved":None,"cohorts":{}}
for name, corpus in (("transfer-7b","supplier-pilot-transfer-v1"),("attachment-contrast-7b","supplier-attachment-transfer-v1")):
    label_file = root / "benchmarks" / corpus / "simulated-labels.json"
    labels = {row["id"]:row["accepted"] for row in json.loads(label_file.read_text())["cases"]}
    trace_file = here / name / "traces.jsonl"
    raw = [json.loads(line) for line in trace_file.read_text().splitlines()]
    by_method = defaultdict(dict)
    for row in raw:
        tid, method, trace = row["id"], row["method"], row["trace"]
        assert tid in labels and tid not in by_method[method]
        rec = trace["recommendation"]
        obs = {o["ref"]:o for o in trace["observations"]}
        refs = rec["citations"]
        cited = bool(refs) and all(ref in obs for ref in refs)
        prefix = f'review:{trace["reviewId"]}/request:{trace["requestId"]}/'
        specific = all(ref.startswith(prefix) for ref in refs)
        matches = [(c["id"], c["text"]) for ref in refs if ref.endswith("/terms") for c in obs[ref]["data"]["clauses"]]
        quoted = (rec["clauseId"], rec["quote"]) in matches
        supported = cited and specific and quoted
        accept = {"paragraph":rec["clauseId"],"document":rec["question"]} in labels[tid]
        assert trace["stop"] == "finished" and trace["amountDecision"] == "withheld"
        by_method[method][tid] = {"correct":accept and supported,"grounded":supported,"steps":len(trace["steps"]),
            "durationMs":trace["durationMs"],"inputTokens":sum(s.get("usage",{}).get("input",0) for s in trace["steps"]),
            "outputTokens":sum(s.get("usage",{}).get("output",0) for s in trace["steps"])}
    official = json.loads((here/name/"scores.json").read_text())
    assert official["traceSha256"] == hashlib.sha256(trace_file.read_bytes()).hexdigest()
    checked = {(row["method"],row["id"]):row for row in official["scores"]["rows"]}
    assert len(checked)==len(raw)
    aggregate = {}
    for method, samples in by_method.items():
        assert set(samples) == set(labels)
        for tid, metrics in samples.items():
            for k,v in metrics.items():
                assert checked[method,tid][k] == v, (method,tid,k)
        times = sorted(v["durationMs"] for v in samples.values())
        aggregate[method] = {k:sum(row[k] for row in samples.values()) for k in ("correct","grounded","steps","inputTokens","outputTokens")}
        aggregate[method].update(cases=len(times),medianLocalMs=round(median(times),2),p95LocalMs=round(times[ceil(.95*len(times))-1],2))
    paired = {}
    for method in sorted(set(by_method)-{"rules"}):
        count = {k:[] for k in ("bothCorrect","onlyRules","onlyModel","bothIncorrect")}
        for tid in labels:
            a,b = by_method["rules"][tid]["correct"],by_method[method][tid]["correct"]
            bucket = ("bothCorrect" if b else "onlyRules") if a else ("onlyModel" if b else "bothIncorrect")
            count[bucket].append(tid)
        paired[method]=count
    result["cohorts"][name]={"rawTraces":len(raw),"methods":aggregate,"pairedByCase":paired,
        "rowsIndependentlyVerified":len(checked),"labelSha256":hashlib.sha256(label_file.read_bytes()).hexdigest(),
        "traceSha256":official["traceSha256"]}
result["scope"]="A grounded quote proves which clause was cited. Only the separately frozen label assigns credit for the selected next document. Latencies are on this one machine. Token totals are usage counters, not a monetary price."
if options.output:
    with options.output.open("x") as out:
        json.dump(result,out,indent=2);out.write("\n")
print(json.dumps({n:b["methods"] for n,b in result["cohorts"].items()},indent=2))
