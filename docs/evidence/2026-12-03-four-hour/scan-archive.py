"""Look for common raw credentials in published text. Never print a candidate value."""
import argparse
import json
import re
from collections import Counter
from pathlib import Path

p=argparse.ArgumentParser()
p.add_argument("--directory",type=Path,required=True)
p.add_argument("--output",type=Path,required=True)
a=p.parse_args()
formats={
    "operator-bearer":rb"\bwop_[A-Za-z0-9_-]{40,}\b",
    "PEM-secret":rb"-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----",
    "private-key-assignment":rb"(?i)\b(?:[a-z0-9_]*private[_-]?key)\s*[\"']?\s*[:=]\s*[\"'](?:0x)?[0-9a-f]{64}[\"']",
    "credential-in-postgres-uri":rb"postgres(?:ql)?://[^\s:/{}]{1,100}:[^\s@/{}]{3,128}@",
    "github-access-token":rb"\b(?:ghp_|github_pat_)[A-Za-z0-9_]{34,}\b",
    "api-secret-token":rb"\bsk-(?:proj-)?[A-Za-z0-9_-]{36,}\b",
    "AWS-access-key":rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
}
regex={key:re.compile(v) for key,v in formats.items()}
extensions={".json",".jsonl",".txt",".md",".log",".tap",".py",".js",".mjs",".ts",".sql",".patch",".html",".xml",".csv"}
found=[];counts=Counter();files=0;scanned_bytes=0
for path in sorted(a.directory.rglob("*")):
    if not path.is_file() or path.suffix.lower() not in extensions or path.resolve()==a.output.resolve():continue
    data=path.read_bytes();files+=1;scanned_bytes+=len(data)
    for category,pattern in regex.items():
        for m in pattern.finditer(data):
            line=data[:m.start()].count(b"\n")+1
            found.append({"path":str(path.relative_to(a.directory)),"line":line,"category":category})
            counts[category]+=1
report={"filesExamined":files,"textBytesExamined":scanned_bytes,"categories":list(formats),"counts":dict(counts),"locations":found,
"scope":"Text formats in the published evidence directory only. No external services, local secrets or private environment opened. Heuristic scan; source records and hashes do not authenticate an external author."}
a.output.write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps({"files":files,"bytes":scanned_bytes,"flags":len(found),"categories":counts}))
