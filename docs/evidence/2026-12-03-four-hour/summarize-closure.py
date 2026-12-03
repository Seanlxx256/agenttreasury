"""Validate release inputs, all endurance rounds, attachment hashes and known external limits."""
import argparse
from pathlib import Path
import hashlib
import json
p=argparse.ArgumentParser()
p.add_argument("--vault",type=Path,required=True);p.add_argument("--output",type=Path,required=True)
a=p.parse_args()
def read(rel):return json.loads((a.vault/rel).read_text())
def hashfile(path):return hashlib.sha256(path.read_bytes()).hexdigest()
one,two=[read(name) for name in ("certified-node22.json","certified-node25.json")]
assert one["passed"] and two["passed"] and one["files"]==two["files"] and one["tests"]==two["tests"]
assert one["tests"]["pass"]==one["tests"]["tests"] and one["tests"]["fail"]==one["tests"]["skipped"]==0
assert read("233-patched-production-runtime/report.json")["passed"]
risk=read("235-fixed-registry-findings.json");old=read("222-registry-findings.json")
assert risk["findings"]==[] and len(old["findings"])==1 and old["findings"][0]["name"]=="ws"
assert risk["inventorySha256"]==hashfile(a.vault/"234-patched-inventory/cyclonedx.json")
cross=read("207-independent-invoice-reconciliation.json");assert cross["reconcilesToDashboard"]
peer=read("213-simulated-agreement.json");assert peer["frozen"] is False and peer["mode"]=="simulated-rehearsal"
rows=[]
for name in ("20-endurance-3h","97-enterprise-90m","128-handoff-80m","177-metered-37m","236-patched-metered-7m"):
    settings=read(name+"/settings.json");report=read(name+"/report.json")
    samples=[json.loads(line) for line in (a.vault/name/"samples.jsonl").read_text().splitlines() if line]
    assert report["passed"] and not report["errors"] and len(samples)==report["rounds"] and report["durationSeconds"]>=settings["seconds"]
    assert [s["round"] for s in samples]==list(range(1,len(samples)+1)) and all(not s.get("error") for s in samples)
    measured=sum(len(s["latencyMs"]) for s in samples)
    setup={"20-endurance-3h":2,"97-enterprise-90m":4,"128-handoff-80m":4,"177-metered-37m":7,"236-patched-metered-7m":7}[name]
    assert measured+setup==report["requests"]
    assert report["counts"]["payments"]==1 and report["counts"]["refunds"]==0
    rows.append({"profile":name,"started":settings["start"],"finished":report["finished"],"seconds":round(report["durationSeconds"],3),"rounds":len(samples),
      "requests":report["requests"],"bootstrapRequests":setup,"requestsInsideRounds":measured,"errors":len(report["errors"]),"p95Ms":report["httpMs"]["p95"],"observedDenied":report["counts"]["denials"],
      "serviceRenewals":report.get("serviceRenewals",0),"serviceRestarts":len(report.get("restarts",[])),"controlOutcomes":report.get("outcomes",{}),
      "sampleFileSha256":hashfile(a.vault/name/"samples.jsonl")})
assert all(row["serviceRestarts"]==2 for row in rows[2:])
result={"passed":True,"release":{"node":[one["node"],two["node"]],"testsPerRuntime":one["tests"],"identicalFileHashes":len(one["files"]),
"runtimeLockSha256":read("234-patched-inventory/summary.json")["lockSha256"],"installedComponents":risk["components"],"publicAdvisoriesAtClose":len(risk["findings"])},
"endurance":rows,"metadata":"Four independent synthetic profiles overlapped in wall time. Each carries its own captured build information. The 37-minute trial started before the ws patch. The fifth profile is the seven-minute patched release trial.",
"humanValidation":{"independentPaymentReturns":0,"externalFeeReviewers":0,"realTimedParticipants":0},
"financialActions":{"newPublicChainPayments":0,"mainnetUsed":False,"refundsSubmitted":0,"messagesSentToSuppliers":0}}
a.output.write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps({"profiles":len(rows),"requests":sum(r["requests"] for r in rows),"errors":sum(r["errors"] for r in rows),"tests":one["tests"]["pass"],"components":risk["components"]}))
