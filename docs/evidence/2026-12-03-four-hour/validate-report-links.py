"""Check local links in the enterprise report and runbook; the outer seal can be checked after publication."""
import argparse
from pathlib import Path
import re
from urllib.parse import unquote,urlsplit
p=argparse.ArgumentParser();p.add_argument("files",nargs="+",type=Path);p.add_argument("--pending-seal",action="store_true");a=p.parse_args()
checked=0;missing=[];deferred=[]
for f in a.files:
    for label,link in re.findall(r"\[([^\]]+)\]\(([^)]+)\)",f.read_text()):
        parsed=urlsplit(link.strip("<>"))
        if parsed.scheme or not parsed.path:continue
        path=f.parent/unquote(parsed.path);checked+=1
        if not path.exists():
            if a.pending_seal and path.name=="2026-12-03-four-hour.manifest.json":deferred.append(str(path))
            else:missing.append({"document":str(f),"link":link})
print({"localLinks":checked,"notYetSealed":deferred,"missing":missing})
if missing:raise SystemExit(1)
