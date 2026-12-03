"""Build the owner closeout from completed local drills and the shipping manifests."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--directory", type=Path, default=Path(__file__).resolve().parent)
parser.add_argument("--output", type=Path)
args = parser.parse_args()
vault = args.directory

def read(name):
    return json.loads((vault / name).read_text())

def records(name):
    return [json.loads(line) for line in (vault / name).read_text().splitlines()]

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

a = read("baseline-metered/report.json")
ar = records("baseline-metered/samples.jsonl")
assert a["passed"] and not a["errors"] and len(ar) == a["rounds"]
assert all(row["round"] == i and row["error"] is None for i, row in enumerate(ar, 1))
assert a["counts"]["payments"] == 1 and a["counts"]["refunds"] == 0
assert a["counts"]["denials"] == 2*a["rounds"] and len(a["restarts"]) == 2 and a["durationSeconds"] >= 6950
def billing(directory):
    end = read(directory + "/revision-endurance.json")
    rows = records(directory + "/revision-samples.jsonl")
    assert end["passed"] and end["secondsObserved"] >= end["secondsRequested"]
    assert len(rows) == end["rounds"] and all(row["rounds"] == i for i, row in enumerate(rows, 1))
    assert rows[-1]["mutations"] == end["mutations"] == end["receipts"]
    return end
bill = billing("candidate-endurance-02")
rev76 = billing("schema76-billing-endurance")
native = read("native-production-endurance/result.json")
native_rows = records("native-production-endurance/samples.jsonl")
assert native["passed"] and len(native_rows) == native["rounds"] and native["schema"] == 75
assert all(all(r["checks"]) and r["money"] == {"payments": 0, "refunds": 0} for r in native_rows)
assert native["secondsObserved"] >= native["secondsRequested"] and native["restarts"] >= 1
withdraw = read("shipping-withdrawal-restarts/result.json")
wr = records("shipping-withdrawal-restarts/rounds.jsonl")
assert withdraw["passed"] and withdraw["rounds"] == len(wr) == 16
assert withdraw["distinctWithdrawnRequests"] == 32
for i, row in enumerate(wr, 1):
    trial = vault / "shipping-withdrawal-restarts" / ("trial-%02d" % i) / "result.json"
    assert digest(trial) == row["resultSha256"]
    observed = json.loads(trial.read_text())
    assert observed["payments"] == observed["refunds"] == 0
    assert [observed[k] for k in ("otherTenantStatus", "operationsStatus", "staleReviewStatus")] == [404, 403, 409]
    assert observed["chargeReinstatedAfterClosure"]["status"] == "open"
r22, r25 = [read(n) for n in ("shipping-clean-node22.json", "shipping-node25.json")]
for r in (r22, r25):
    assert r["passed"] and r["tests"] == dict(tests=398, **{"pass":398}, fail=0, cancelled=0, skipped=0)
assert r22["files"] == r25["files"] and len(r22["files"]) == 693
sequence = records("shipping-model-sequence.jsonl")
assert sequence[-1]["phase"] == "complete"
assert len([s for s in sequence if s["phase"] == "end" and s["code"] == 0]) == 4
production = read("shipping-three-process/result.json")
assert production["passed"] and production["schema"] == 76
malformed = read("shipping-invalid-transport/result.json")
model = read("shipping-real-model-outage/result.json")
assert malformed["passed"] and model["passed"] and len(model["model"]["digest"]) == 64
invalid = read("shipping-invalid-transport/invalid.json")
assert invalid["status"] == "failed" and invalid["stop"] == "invalid-choice"
assert invalid["rulesAvailable"] and not any(invalid["money"].values())
for name in ("shipping-invalid-transport", "shipping-real-model-outage"):
    for sub in ("ready", "outage", "recovered"):
        r = read(f"{name}/{sub}.json")
        assert all(v == 0 for v in r["money"].values())
        assert r["status"] == ("failed" if sub == "outage" else "completed")
restore = read("shipping-browser-restore/restore-result.json")
assert len(restore["receipts"]) == 6 and all(restore[k] for k in ("revokedIdentityRejected","otherOrganizationRejected","admittedOnlyAfterCheckpoint"))
assert read("offline-receipts-shipping.json")["verified"] == 6
scores = read("supplier-score-crosscheck.json")
assert sum(c["rowsIndependentlyVerified"] for c in scores["cohorts"].values()) == 108
assert read("schema76-hot-restore-02/report.json")["tableCount"] == 71
assert read("schema76-wal-restore/report.json")["status"] == "passed"
repeat = read("training-repeat-result.json")
assert repeat["weightsFileIdentical"] and repeat["tensorShapeTypeAndBytesIdentical"]
assert all(v == 30 for v in repeat["unchangedChoicesOf30"].values())
assert "pass 3" in (vault / "redis-final.tap").read_text()
handoff = read("participant-handoff/receipt.json")
assert handoff["humanReviewers"] == 0 and handoff["formalLabels"] is None
doc = {
    "passed": True, "measuredAtUtc": datetime.now(timezone.utc).isoformat(),
    "scheduledWindowShanghai": ["2026-12-03T06:17:08+08:00","2026-12-03T08:17:08+08:00"],
    "scope": "Local engineering, simulation, independent rebuilds and timed drills. Durations overlap. No public-network writes or human observations.",
    "baseline": a, "candidate": bill, "native": native, "schema76": rev76,
    "buildScope": {"baseline":"opening snapshot", "candidate":"intermediate billing lineage", "native":"schema 75, fixture model","schema76":"withdrawal repair build before post-closure re-bill change","withdrawals":"exact shipping build with re-bill change"},
    "withdrawals": withdraw, "shipping": {"tests":[r22["tests"],r25["tests"]],"runtimes":[r22["node"],r25["node"]],"identicalHashedFiles":693,"redisTests":3,"productionLayoutSchema":76,"loopbackSequence":sequence,"coldRestoreReceipts":len(restore["receipts"]),"outageModel": model["model"],"hotRestoreTables":71},
    "training": {"identicalWeightFiles":True,"identicalTensorCount":repeat["tensorCount"],"repeatedChoices":repeat["unchangedChoicesOf30"]},
    "humanParticipants": 0, "formalHumanLabels": False, "newOnchainPayments":0, "realFunds":False,
}
output = args.output or vault / "closeout-measurements.json"
with output.open("x") as out:
    json.dump(doc,out,indent=2);out.write("\n")
print(json.dumps({k:doc[k]["rounds"] for k in ("baseline","candidate","native","schema76","withdrawals")}))
