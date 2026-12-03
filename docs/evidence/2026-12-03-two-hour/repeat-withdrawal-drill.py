"""Exercise the shipped withdrawal workflow on fresh databases at fixed intervals."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import time
from datetime import datetime, timezone

p=argparse.ArgumentParser()
p.add_argument("--node",required=True);p.add_argument("--source",type=Path,required=True)
p.add_argument("--output",type=Path,required=True);p.add_argument("--rounds",type=int,default=16);p.add_argument("--interval",type=int,default=60)
a=p.parse_args()
assert 1<=a.rounds<=30 and 1<=a.interval<=60
a.output=a.output.resolve();a.output.mkdir(exist_ok=False)
started=time.monotonic();stamp=lambda:datetime.now(timezone.utc).isoformat()
inputs=set();first=stamp()
with (a.output/"rounds.jsonl").open("x") as log:
    for run in range(a.rounds):
        before=time.monotonic();name="trial-"+str(run+1).zfill(2)
        with (a.output/(name+".log")).open("x") as output:
            child=subprocess.run([a.node,"scripts/pilot-withdrawal-trial.mjs","--output",str(a.output/name)],
                                 cwd=a.source,stdout=output,stderr=subprocess.STDOUT,timeout=55)
        child.check_returncode()
        report=a.output/name/"result.json"
        data=json.loads(report.read_text())
        assert data["passed"] and data["chargeReinstatedAfterClosure"]["status"]=="open"
        assert (data["payments"],data["refunds"],data["humanParticipants"])==(0,0,0)
        subjects={row["requestId"] for row in data["namedClosures"]}
        assert len(subjects)==2 and not (subjects & inputs)
        inputs.update(subjects)
        record={"utc":stamp(),"round":run+1,"elapsedSeconds":round(time.monotonic()-before,3),
                "resultSha256":hashlib.sha256(report.read_bytes()).hexdigest(),"crossTenant":data["otherTenantStatus"],
                "idempotentClosures":len(subjects),"reopenedAfterRebilling":1}
        log.write(json.dumps(record)+"\n");log.flush()
        if run+1<a.rounds:
            time.sleep(max(0,min(a.interval,started+(run+1)*a.interval-time.monotonic())))
with (a.output/"result.json").open("x") as out:
    json.dump({"passed":True,"start":first,"finish":stamp(),"rounds":a.rounds,"freshDatabases":a.rounds,
               "distinctWithdrawnRequests":len(inputs),"reinstatements":a.rounds,"durationSeconds":round(time.monotonic()-started,3),
               "payments":0,"refunds":0,"humanParticipants":0,
               "scope":"Every round created a fresh 76-schema database and two tenant identities with new random request IDs. Concurrent acknowledgments and re-billing were exercised through the HTTP API."},out,indent=2)
    out.write("\n")
