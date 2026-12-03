"""Assemble the local owner delivery. The detached receipt covers the finished ZIP."""
import argparse
import hashlib
import json
import stat
import subprocess
from datetime import datetime, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

p = argparse.ArgumentParser()
for arg in ("archive", "receipt", "report", "pdf", "report-source", "adapter", "repeat-adapter", "base-manifest"):
    p.add_argument("--" + arg, type=Path, required=True)
a = p.parse_args()
root = Path.cwd()
vault = Path(__file__).resolve().parent
relative_vault = vault.relative_to(root)
seal = vault.with_name(vault.name + ".manifest.json")
assert not a.archive.exists() and not a.receipt.exists()
assert json.loads((vault / "closeout-measurements.json").read_text())["passed"]
src = json.loads((vault / "delivery-source.json").read_text())["files"]
items = {}
def include(path, dest):
    assert path.is_file() and not path.is_symlink(), path
    key = str(dest)
    assert key not in items and not any(p.startswith(".env") or p == ".git" or p == "__pycache__" for p in Path(key).parts)
    items[key] = path

for name, expected in sorted(src.items()):
    path = root / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        assert name in {"docs/pilot-remediation-2026-12-03.md", "docs/enterprise-agent-spending.md"}
    include(path, Path("agenttreasury") / name)
for name in (".gitignore", "compose.yaml"):
    include(root / name, Path("agenttreasury") / name)
for path in sorted(vault.rglob("*")):
    if path.is_file():
        include(path, Path("agenttreasury") / path.relative_to(root))
include(seal,Path("agenttreasury") / seal.relative_to(root))
for path, name in ((a.report, "report/acceptance-zh.docx"), (a.pdf, "report/acceptance-zh.pdf"),
                   (a.report_source, "report/build_report.py"), (a.base_manifest, "training/base-download-manifest.json")):
    include(path, name)
for label, source in (("original",a.adapter),("repeat",a.repeat_adapter)):
    for name in ("adapter_config.json","0000060_adapters.safetensors","0000120_adapters.safetensors","0000180_adapters.safetensors","adapters.safetensors"):
        include(source / name, f"training/{label}/{name}")
start = """AgentTreasury | two-hour owner evidence | December 3, 2026

Read report/acceptance-zh.pdf or the editable Word file.
Read agenttreasury/docs/pilot-remediation-2026-12-03.md and the nested run-index.md.
The code, evidence, raw logs, frozen simulated inputs and both adapter runs are included.
The participant ZIPs under participant-handoff are the only files meant for individual study participants.
The owner archive contains labels. Keep it with the study coordinator during blind evaluation.

To verify a copy with only Python 3, extract the verifier and run from the directory containing the owner ZIP:
python3 verify-owner-archive.py AgentTreasury-Two-Hour-Evidence.zip --receipt AgentTreasury-Two-Hour-Evidence.receipt.json
The verifier is at agenttreasury/docs/evidence/2026-12-03-two-hour/verify-owner-archive.py.
Securely retain the detached receipt or an independently communicated digest when verifying provenance.
The evidence seal and per-entry manifest detect later byte changes relative to a trusted digest.

From the extracted agenttreasury directory:
python3 docs/evidence/2026-12-03-two-hour/replay-training.py --help
npm ci
npm run verify:portfolio -- --output /tmp/agenttreasury-portfolio-fresh.json

Use a fresh, isolated PostgreSQL-capable environment for new application runs. Native Node and
MLX/Ollama binary dependencies, model base weights, secrets and environment files are not bundled.
The prior owner ZIP is required only to reproduce the delivery-to-delivery patch comparison.
No participant or supplier was contacted, no new payment was broadcast, and both trained adapters remain offline.
"""
manifest = {"format":"agenttreasury.owner.timed-delivery.v1","files":{}}
def record(archive,key,body,mode):
    item = ZipInfo(key)
    item.compress_type = ZIP_DEFLATED
    item.create_system = 3
    item.external_attr = ((stat.S_IFREG | mode) << 16)
    archive.writestr(item, body)
    manifest["files"][key] = {"bytes":len(body),"sha256":hashlib.sha256(body).hexdigest()}
with ZipFile(a.archive, "x", compression=ZIP_DEFLATED, compresslevel=6) as archive:
    for name, path in sorted(items.items()):
        record(archive, name, path.read_bytes(), 0o755 if path.stat().st_mode & 0o111 else 0o644)
    record(archive,"START-HERE.txt",start.encode(),0o644)
    rendered = json.dumps(manifest,indent=2,sort_keys=True).encode() + b"\n"
    archive.writestr("file-manifest.json",rendered)
a.archive.chmod(0o600)
spec = spec_from_file_location("verify_archive",vault/"verify-owner-archive.py")
mod = module_from_spec(spec)
# Load the verifier without writing bytecode into the sealed evidence directory.
exec(compile((vault/"verify-owner-archive.py").read_bytes(), str(vault/"verify-owner-archive.py"), "exec"), mod.__dict__)
receipt = mod.inspect(a.archive)
receipt.update(createdUtc=datetime.now(timezone.utc).isoformat(),name=a.archive.name,
               repositoryHead=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
               realFunds=False,humanParticipants=0,formalLabels=False)
with a.receipt.open("x") as out:
    json.dump(receipt,out,indent=2);out.write("\n")
a.receipt.chmod(0o600)
print(json.dumps(receipt,indent=2))
