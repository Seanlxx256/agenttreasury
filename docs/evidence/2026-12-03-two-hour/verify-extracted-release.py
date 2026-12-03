"""Extract a verified owner ZIP into a fresh directory and rerun acceptance from its files."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile

p = argparse.ArgumentParser()
for key in ("zip", "receipt", "destination", "proof", "node-bin"):
    p.add_argument("--"+key, type=Path, required=True)
a = p.parse_args()
dest = a.destination.resolve()
proof = a.proof.resolve()
dest.mkdir(exist_ok=False)
proof.mkdir(exist_ok=False)
clock = lambda: datetime.now(timezone.utc).isoformat()
node = a.node_bin.resolve()
raw = a.zip.read_bytes()
receipt = json.loads(a.receipt.read_text())
assert hashlib.sha256(raw).hexdigest() == receipt["sha256"]
with zipfile.ZipFile(a.zip) as archive:
    manifest = json.loads(archive.read("file-manifest.json"))["files"]
    assert set(manifest) | {"file-manifest.json"} == set(archive.namelist())
    for i in archive.infolist():
        path = (dest / i.filename).resolve()
        assert dest in path.parents
        data = archive.read(i)
        if i.filename != "file-manifest.json":
            assert hashlib.sha256(data).hexdigest() == manifest[i.filename]["sha256"]
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
        path.chmod(0o755 if (i.external_attr>>16)&0o111 else 0o644)
root = dest / "agenttreasury"
vault = root / "docs/evidence/2026-12-03-two-hour"
assert not (root/".env").exists() and not (root/"node_modules").exists()
env = {k:v for k,v in os.environ.items() if k in ("HOME","PATH","TMPDIR","TEMP","TMP","LANG","LC_ALL")}
env["PATH"] = str(node)+os.pathsep+env["PATH"]
timepoints = []
def run(key, cmd, seconds):
    started = clock()
    with (proof / (key + ".log")).open("x") as out:
        process = subprocess.run([str(arg) for arg in cmd],cwd=root,env=env,stdout=out,stderr=subprocess.STDOUT,timeout=seconds)
    timepoints.append({"step":key,"startUtc":started,"endUtc":clock(),"exit":process.returncode})
    with (proof/"events.jsonl").open("a") as out: out.write(json.dumps(timepoints[-1])+"\n")
    process.check_returncode()
run("weights",[sys.executable,vault/"replay-training.py","--original",dest/"training/original","--repeat",dest/"training/repeat"],30)
run("investigation-scores",[sys.executable,vault/"replay-supplier-scores.py"],20)
run("closeout",[sys.executable,vault/"closeout-measurements.py","--output",proof/"closeout-recomputed.json"],20)
run("nested-seal",[node/"node","scripts/audit-run-evidence.mjs","verify","--directory",vault,"--manifest",vault.with_name(vault.name+".manifest.json"),"--expected-sha256",receipt["evidenceSealSha256"]],25)
run("locked-offline-install",[node/"npm","ci","--offline","--no-audit","--no-fund"],45)
run("portfolio",[node/"node","scripts/verify-portfolio.mjs","--output",proof/"portfolio.json"],260)
report = json.loads((proof/"portfolio.json").read_text())
shipped = json.loads((vault/"shipping-clean-node22.json").read_text())
assert report["passed"] and report["tests"] == shipped["tests"] and report["files"] == shipped["files"]
run("restored-receipts",[node/"node",vault/"replay-handoff-pins.mjs","--input",vault/"shipping-browser-restore"],20)
summary={"verified":True,"sourceZipSha256":receipt["sha256"],"finishedUtc":clock(),"steps":timepoints,"runtime":report["node"],"tests":report["tests"],"matchingHashedInputs":len(report["files"]),"realFunds":False,"humanParticipants":0,"mode":"fresh ZIP extraction, offline locked dependencies and actual isolated PostgreSQL test suite"}
with (proof/"result.json").open("x") as out: json.dump(summary,out,indent=2);out.write("\n")
print(json.dumps(summary))
