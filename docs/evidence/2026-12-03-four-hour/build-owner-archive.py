"""Create one portable owner archive after the evidence seal. Never modify the sealed tree."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
p=argparse.ArgumentParser()
for name in ("vault","manifest","verification","output","receipt"):p.add_argument("--"+name,type=Path,required=True)
p.add_argument("--pin",required=True);a=p.parse_args()
sha=lambda data:hashlib.sha256(data).hexdigest()
repo=Path.cwd();workspace=repo.parent
raw=a.manifest.read_bytes();seal=json.loads(raw);assert sha(raw)==a.pin and json.loads(a.verification.read_text())["verified"]
assert a.receipt.resolve().parent!=a.vault.resolve() and a.output.resolve().parent!=a.vault.resolve()
index=json.loads((a.vault/"closing-source-files.json").read_text())
baseline=subprocess.check_output(["git","archive","--format=tar.gz",index["head"]])
tree={};modes={}
with tarfile.open(fileobj=io.BytesIO(baseline),mode="r:gz") as archive:
    for item in archive:
        if item.isfile():
            assert not Path(item.name).is_absolute() and ".." not in Path(item.name).parts
            tree[item.name]=archive.extractfile(item).read();modes[item.name]=item.mode & 0o777
        elif not item.isdir():raise ValueError("Unexpected symbolic or special source")
for row in index["files"]:
    name=row["path"];path=repo/name
    if row["closingSha256"] is None:tree.pop(name,None);continue
    blob=path.read_bytes();assert sha(blob)==row["closingSha256"];tree[name]=blob;modes[name]=path.stat().st_mode & 0o777
for name in tree:
    assert ".git" not in Path(name).parts and "node_modules" not in Path(name).parts and Path(name).name!=".env"
comp=json.loads((a.vault/"companion-deliverables.json").read_text())["files"]
seen=set();total=0
with ZipFile(a.output,"x",compression=ZIP_DEFLATED,compresslevel=5) as z:
    def add(name,blob,mode=0o644):
        global total
        assert name not in seen and not Path(name).is_absolute() and ".." not in Path(name).parts
        entry=ZipInfo(name,(2026,12,3,6,7,38));entry.create_system=3;entry.external_attr=(0o100000|mode)<<16;entry.compress_type=ZIP_DEFLATED
        z.writestr(entry,blob);seen.add(name);total+=len(blob)
    for name,blob in sorted(tree.items()):add("agenttreasury/"+name,blob,modes[name])
    for item in seal["files"]:
        f=a.vault/item["path"];blob=f.read_bytes();assert len(blob)==item["bytes"] and sha(blob)==item["sha256"]
        add("agenttreasury/"+str(f),blob,f.stat().st_mode & 0o777)
    for path in [a.manifest,a.verification]:add("agenttreasury/"+str(a.vault.parent/path.name),path.read_bytes())
    for f in comp:
        data=(workspace/f["path"]).read_bytes();assert sha(data)==f["sha256"]
        if f["path"] in seen:
            assert tree[f["path"].removeprefix("agenttreasury/")]==data;continue
        add(f["path"],data)
    add("baseline-source.tar.gz",baseline)
    guide=("AgentTreasury owner archive\n\nOpen outputs/AgentTreasury-Four-Hour-Engineering-Report.docx for the Chinese findings. "
      "The agenttreasury folder contains the project source and original records, including failed tests, synthetic model traces and machine outputs. "
      "See docs/enterprise-engineering-report-2026-12-03.md and docs/evidence/2026-12-03-four-hour/run-index.md. "
      "The baseline-source.tar.gz file is the git archive of "+index["head"]+". The project includes a cleanly applicable patch and an attribution inventory. "
      "The two model adapter directories are research outputs. Base model files are not bundled; an exact acquisition manifest is provided. No real operators took part. "
      "Keep this full owner archive separate from participants. Give each participant only their corresponding ZIP under outputs/AgentTreasury-Independent-Review-Kits.\n\n"
      "From the agenttreasury directory verify the sealed run with:\nnode scripts/audit-run-evidence.mjs verify --directory "+str(a.vault)+" --manifest "+str(a.vault.parent/a.manifest.name)+" --expected-sha256 "+a.pin+"\n")
    add("START-HERE.txt",guide.encode())
a.output.chmod(0o600)
with ZipFile(a.output) as z:
    assert z.testzip() is None and len(z.namelist())==len(seen)
result={"archive":a.output.name,"sha256":sha(a.output.read_bytes()),"archiveBytes":a.output.stat().st_size,
        "members":len(seen),"uncompressedBytes":total,"sealedEvidenceFiles":seal["count"],"sealedManifestSha256":a.pin,
        "baselineCommit":index["head"],"verifiedZipCrc":True,
        "scope":"Complete project source (without Git history or installed dependencies), baseline source archive, sealed evidence, reports, both adapter sets and five study handoffs. Local configuration and unpublished credentials excluded."}
with a.receipt.open("x") as out:json.dump(result,out,indent=2);out.write("\n")
print(json.dumps(result))
