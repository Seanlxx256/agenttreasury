"""Apply the published patch to a fresh archive of its baseline and verify every listed source."""
from pathlib import Path
import argparse
import hashlib
import io
import json
import subprocess
import tarfile
import tempfile

p=argparse.ArgumentParser()
p.add_argument("--source-index",type=Path,required=True)
p.add_argument("--patch",type=Path,required=True)
p.add_argument("--output",type=Path,required=True)
a=p.parse_args()
index=json.loads(a.source_index.read_text());patch=a.patch.resolve()
sha=lambda data: hashlib.sha256(data).hexdigest()
assert sha(patch.read_bytes())==index["sourcePatchSha256"]
archive=subprocess.run(["git","archive","--format=tar",index["head"]],check=True,capture_output=True).stdout
with tempfile.TemporaryDirectory(prefix="agenttreasury-source-reconstruction-") as scratch:
    with tarfile.open(fileobj=io.BytesIO(archive),mode="r:") as tar:
        tar.extractall(path=scratch,filter="data")
    for flags in [["--check"],[]]:
        subprocess.run(["git","apply","--whitespace=nowarn",*flags,str(patch)],cwd=scratch,check=True,capture_output=True)
    rows=[]
    for entry in index["files"]:
        if not entry["includedInSourcePatch"]:continue
        path=Path(scratch)/entry["path"];actual=sha(path.read_bytes()) if path.is_file() else None
        assert actual==entry["closingSha256"],"Reconstructed file differs: "+entry["path"]
        rows.append(entry["path"])
result={"passed":True,"startingCommit":index["head"],"sourcePatchSha256":index["sourcePatchSha256"],"verifiedPaths":len(rows),
        "scope":"Clean git archive + checked patch apply + final content hashes. Omitted historical evidence and the separate run vault are outside this operation."}
a.output.write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result))
