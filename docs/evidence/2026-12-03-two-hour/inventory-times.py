"""Record the observable file times of evidence already written before the sealing step."""
import json
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
output = here / "artifact-times.jsonl"
events = []
for path in here.rglob("*"):
    if path.is_file() and path != output:
        s = path.stat()
        events.append({"artifact":str(path.relative_to(here)),"bytes":s.st_size,
                       "lastWriteUtc":datetime.fromtimestamp(s.st_mtime,timezone.utc).isoformat()})
with output.open("x") as out:
    for event in sorted(events,key=lambda e:(e["lastWriteUtc"], e["artifact"])):
        out.write(json.dumps(event) + "\n")
print(len(events))
