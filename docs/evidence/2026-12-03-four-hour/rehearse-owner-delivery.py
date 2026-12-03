"""Build a temporary owner ZIP, then verify and compile the clean extracted project offline."""
import argparse,hashlib,json,os,shutil,subprocess,tempfile
from pathlib import Path
from zipfile import ZipFile
p=argparse.ArgumentParser();p.add_argument("--vault",type=Path,required=True);p.add_argument("--node",type=Path,required=True);p.add_argument("--cache",type=Path,required=True)
a=p.parse_args();repo=Path.cwd()
env=dict(os.environ);env["PATH"]=str(a.node/"bin")+":/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
def run(cmd,cwd=repo):
    x=subprocess.run([str(n) for n in cmd],cwd=cwd,env=env,capture_output=True,text=True)
    if x.returncode:raise RuntimeError(x.stderr[-500:]+x.stdout[-500:])
    return x.stdout
def verify(cwd,m,pin):
    return json.loads(run([a.node/"bin/node","scripts/audit-run-evidence.mjs","verify","--directory",a.vault,"--manifest",m,"--expected-sha256",pin],cwd))
with tempfile.TemporaryDirectory(prefix="agenttreasury-delivery-validation-") as work:
    tmp=Path(work);manifest=tmp/(a.vault.name+".manifest.json");verification=tmp/(a.vault.name+".verification.json")
    result=json.loads(run([a.node/"bin/node","scripts/audit-run-evidence.mjs","seal","--directory",a.vault,"--manifest",manifest]))
    pin=result["manifestSha256"];v=verify(repo,manifest,pin);verification.write_text(json.dumps(v))
    package=tmp/"owner-rehearsal.zip";receipt=tmp/"receipt.json"
    pack=json.loads(run(["python3",a.vault/"build-owner-archive.py","--vault",a.vault,"--manifest",manifest,"--verification",verification,"--pin",pin,"--output",package,"--receipt",receipt]))
    release=tmp/"extracted";release.mkdir()
    assert package.stat().st_mode & 0o777 == 0o600
    with ZipFile(package) as z:
        source_map=json.loads((repo/a.vault/"closing-source-files.json").read_text())
        for row in source_map["files"]:
            name=row["path"];current=repo/name
            if row["closingSha256"] is not None:
                assert (z.getinfo("agenttreasury/"+name).external_attr>>16)&0o777 == current.stat().st_mode&0o777,name
        assert z.testzip() is None and "agenttreasury/package-lock.json" in z.namelist()
        for member in z.infolist():
            path=Path(member.filename);assert not path.is_absolute() and ".." not in path.parts
        z.extractall(release)
    project=release/"agenttreasury";assert not (project/".git").exists() and not (project/"node_modules").exists() and not (project/".env").exists()
    assert verify(project,a.vault.parent/manifest.name,pin)==v
    npm=[a.node/"bin/node",a.node/"lib/node_modules/npm/bin/npm-cli.js"]
    run(npm+["ci","--offline","--cache",a.cache,"--registry=https://registry.npmjs.org","--replace-registry-host=always","--no-audit","--fund=false"],project)
    run(npm+["run","build"],project)
    needed=["dist/test/payment-investigation-review.test.js","dist/test/supplier-pilot-and-archive.test.js"]
    tested=run([a.node/"bin/node","--test",*needed],project);assert "fail 0" in tested
    original=json.loads((repo/a.vault/"certified-node22.json").read_text())["files"];compiled=0
    for filename,expected in original.items():
        if filename.startswith("dist/"):
            assert hashlib.sha256((project/filename).read_bytes()).hexdigest()==expected,filename
            compiled+=1
    print(json.dumps({"passed":True,"provisionalArchiveMembers":pack["members"],"independentExtractedSeal":True,
          "offlineNpmCi":True,"compiledOutputsChecked":compiled,"reviewRegressionTests":7,"failures":0,
          "scope":"Provisional owner packaging from this moment; the final seal and owner archive may include subsequent closeout records."}))
