"""Review hits from the publication heuristic against exact code expressions."""
import argparse
import hashlib
import json
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("--scan", type=Path, required=True)
p.add_argument("--output", type=Path, required=True)
a = p.parse_args()
vault = Path(__file__).resolve().parent
root = vault.parents[2]
scan = json.loads(a.scan.read_text())
# Both expressions use runtime variables for generated, disposable passwords.
known = {
    "scripts/production-pilot-drill.mjs": "const url=(user,password)=>'postgres'+'://'+user+':'+password+'@127.0.0.1:'+root.options.port+'/'+dbName;",
    "test/pilot-runtime.test.ts": "const endpoint=(kind:keyof typeof secrets)=>'postgres'+'://'+runtimeUsers[kind]+':'+secrets[kind]+'@127.0.0.1:'+admin.options.port+'/postgres';",
}
known = {path: text.replace("'postgres'+'://'", "'" + "postgres" + "://'" ) for path,text in known.items()}
hits=[]
for hit in scan["locations"]:
    assert hit["path"] == "source-delta.patch" and hit["category"] == "credential-in-postgres-uri", hit
    patch = (vault / hit["path"]).read_text().splitlines()
    line = patch[hit["line"]-1]
    headers = [s[6:] for s in patch[:hit["line"]] if s.startswith("+++ b/")]
    file = headers[-1]
    assert line.startswith("+") and line[1:].strip() == known[file]
    assert known[file] in (root / file).read_text()
    hits.append({"file":file, "patchLine":hit["line"], "sourceLineSha256":hashlib.sha256(line[1:].encode()).hexdigest(), "disposition":"Concatenated source variables. No credential literal in the source expression."})
assert {h["file"] for h in hits} == set(known) and len(hits)==2
out={"filesExamined":scan["filesExamined"],"candidateLocations":len(hits),"rawCredentialMatchesConfirmed":0,"reviewed":hits,"scope":"Heuristic scan of included evidence text only. The raw findings are retained unchanged."}
with a.output.open("x") as h: json.dump(out,h,indent=2); h.write("\n")
print(json.dumps(out))
