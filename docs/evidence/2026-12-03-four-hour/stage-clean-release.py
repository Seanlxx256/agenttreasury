"""Prepare an isolated runtime and a credential-free reproduction tree from project source."""
import argparse,hashlib,json,shutil,subprocess,tarfile
from pathlib import Path
p=argparse.ArgumentParser()
for name in ("archive","stage","source","report"):p.add_argument("--"+name,type=Path,required=True)
p.add_argument("--expected",required=True)
a=p.parse_args();dat=a.archive.read_bytes()
assert hashlib.sha256(dat).hexdigest()==a.expected,"Node release checksum mismatch"
with tarfile.open(a.archive,"r:gz") as archive:
    members=archive.getmembers();top=members[0].name.split("/")[0]
    assert all(x.name==top or x.name.startswith(top+"/") for x in members)
    archive.extractall(path=a.stage.parent,filter="data")
a.stage.mkdir(exist_ok=False)
listing=subprocess.run(["git","ls-files","--cached","--others","--exclude-standard","-z"],cwd=a.source,check=True,capture_output=True).stdout
files=[]
for rel in listing.decode().strip("\0").split("\0"):
    path=Path(rel)
    if not path.parts:continue
    if path.parts[:2]==("docs","evidence") and len(path.parts)>2 and path.parts[2].startswith("2026-12-03-four-hour"):continue
    if any(part==".env" or part.startswith(".env.") for part in path.parts):continue
    if path.parts[0] not in ["src","test","db","benchmarks","scripts","console","docs",".github"] and rel not in ["package.json","package-lock.json","tsconfig.json","README.md","Dockerfile",".dockerignore","compose.operations.yaml"]:continue
    src=a.source/path
    if not src.is_file() or src.is_symlink():continue
    target=a.stage/path;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(src,target)
    files.append({"path":rel,"sha256":hashlib.sha256(target.read_bytes()).hexdigest()})
assert not (a.stage/"node_modules").exists() and not (a.stage/"dist").exists() and not (a.stage/".env").exists()
with a.report.open("x") as out:json.dump({"nodeArchive":a.archive.name,"archiveSha256":a.expected,"root":str(a.stage),"includedFileCount":len(files),"files":files},out,indent=2)
print("Verified official distribution and copied",len(files),"project files without prebuilt code, dependencies or local credentials.")
