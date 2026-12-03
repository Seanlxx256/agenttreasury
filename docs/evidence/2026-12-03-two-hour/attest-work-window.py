"""Attach an observed end time and an independent ZIP replay to the immutable owner receipt."""
import argparse
import hashlib
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

p = argparse.ArgumentParser()
for key in ("receipt","replay","output"):
    p.add_argument("--"+key, type=Path, required=True)
a = p.parse_args()
here = Path(__file__).resolve().parent
clock = datetime.now(ZoneInfo("Asia/Shanghai"))
check = json.loads((here/"closeout-measurements.json").read_text())
start,deadline = [datetime.fromisoformat(v) for v in check["scheduledWindowShanghai"]]
assert clock >= deadline and (deadline-start).total_seconds()==7200
owner = json.loads(a.receipt.read_text())
redo = json.loads(a.replay.read_text())
assert check["passed"] and redo["verified"]
assert redo["sourceZipSha256"]==owner["sha256"] and redo["matchingHashedInputs"]==693
assert redo["tests"]["pass"]==398 and redo["tests"]["fail"]==0
result={"scheduledStartShanghai":start.isoformat(),"scheduledEndShanghai":deadline.isoformat(),
        "scheduledSeconds":7200,"observedCloseShanghai":clock.isoformat(),
        "elapsedWallSecondsAtClose":round((clock-start).total_seconds(),3),
        "firstSavedArtifact":"opening-worktree.txt","firstMeteredWorkloadStartUtc":json.loads((here/"baseline-metered/settings.json").read_text())["start"],
        "ownerZipSha256":owner["sha256"],"ownerReceiptSha256":hashlib.sha256(a.receipt.read_bytes()).hexdigest(),
        "archiveReplayReceiptSha256":hashlib.sha256(a.replay.read_bytes()).hexdigest(),
        "archiveReplayFinishedUtc":redo["finishedUtc"],"freshArchiveTests":redo["tests"],"humanParticipants":0,"newOnchainPayments":0,
        "scope":"Wall time of an engineering session with concurrent code, local tests, real model work, observation and package verification. It is not a measurement of human labor or CPU time."}
with a.output.open("x") as out:json.dump(result,out,indent=2);out.write("\n")
print(json.dumps(result))
