"""Compare public source to the prior owner delivery and verify the exact patch on a fresh copy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--previous",type=Path,required=True)
parser.add_argument("--previous-receipt",type=Path,required=True)
parser.add_argument("--output",type=Path,required=True)
args = parser.parse_args()
out = args.output.resolve()
root = Path.cwd()
hash_bytes = lambda b: hashlib.sha256(b).hexdigest()
old_receipt = json.loads(args.previous_receipt.read_text())
assert hash_bytes(args.previous.read_bytes()) == old_receipt["sha256"]

def take(name):
    path = Path(name)
    if not path.parts or path.is_absolute() or ".." in path.parts or any(part.startswith(".env") for part in path.parts):
        return False
    if path.parts[:2] == ("docs","evidence"):
        return False
    return (path.parts[0] in {".github","benchmarks","console","db","docs","scripts","src","test"} or
            name in {".dockerignore",".gitignore","Dockerfile","README.md","compose.yaml","compose.operations.yaml",
                     "package.json","package-lock.json","tsconfig.json"})

def write_tree(dest,tree):
    for name,(content,mode) in tree.items():
        file=dest/name
        file.parent.mkdir(parents=True,exist_ok=True)
        file.write_bytes(content);file.chmod(mode)

def inventory(tree):
    return {name:{"sha256":hash_bytes(data),"executable":bool(mode&0o111)} for name,(data,mode) in tree.items()}

before = {}
with zipfile.ZipFile(args.previous) as z:
    for item in z.infolist():
        if not item.filename.startswith("agenttreasury/") or item.is_dir():
            continue
        name=item.filename.removeprefix("agenttreasury/")
        if take(name):
            mode=(item.external_attr>>16)&0o777
            before[name]=(z.read(item),mode or 0o644)
after = {}
selected=subprocess.check_output(["git","ls-files","--cached","--others","--exclude-standard","-z"]).decode().strip("\0").split("\0")
for name in selected:
    if not take(name):
        continue
    path=root/name
    if path.is_file():
        assert not path.is_symlink()
        after[name]=(path.read_bytes(),path.stat().st_mode & 0o777)
old,new=inventory(before),inventory(after)
changes=[{"path":name,"previous":old.get(name),"current":new.get(name)} for name in sorted(old.keys()|new.keys()) if old.get(name)!=new.get(name)]
patchfile=out/"source-delta.patch"
with tempfile.TemporaryDirectory(prefix="agenttreasury-delta-") as temporary:
    temp=Path(temporary)
    first=temp/"work";second=temp/"verify";first.mkdir();second.mkdir()
    write_tree(first,before);write_tree(second,before)
    def git(cwd,*args):
        return subprocess.check_output(["git","-c","core.autocrlf=false","-c","core.filemode=true","-C",str(cwd),*args])
    git(first,"init","-q")
    git(first,"add","-f","--",".")
    for name in before.keys()-after.keys():
        (first/name).unlink()
    write_tree(first,after)
    new_files=sorted(after.keys()-before.keys())
    if new_files:
        git(first,"add","-N","-f","--",*new_files)
    patch=git(first,"diff","--no-ext-diff","--no-color","--binary","--full-index")
    with patchfile.open("xb") as f:
        f.write(patch)
    git(second,"apply","--check",str(patchfile))
    git(second,"apply","--whitespace=nowarn",str(patchfile))
    restored={str(p.relative_to(second)):(p.read_bytes(),p.stat().st_mode&0o777) for p in second.rglob("*") if p.is_file()}
    assert inventory(restored)==new
receipt={"comparedAgainst":args.previous.name,"previousArchiveSha256":old_receipt["sha256"],
         "previousSources":len(old),"currentSources":len(new),"changed":len(changes),
         "patchSha256":hash_bytes(patchfile.read_bytes()),"appliedAndVerifiedEverySource":True,
         "scope":"Public code, configuration, documentation and benchmarks compared with the previously delivered owner ZIP. This is a delivery-to-delivery comparison. Evidence directories and the separate report and adapter artifacts are catalogued independently.",
         "changes":changes}
with (out/"source-delta.json").open("x") as f:
    json.dump(receipt,f,indent=2);f.write("\n")
print(f"Verified {len(changes)} source changes across {len(new)} current files.")
