"""Build a reviewable source snapshot without changing Git's index or opening secrets."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument("--evidence", required=True, type=Path)
parser.add_argument("--output", required=True, type=Path)
args = parser.parse_args()
vault, output = args.evidence, args.output
output.mkdir(parents=True, exist_ok=True)

def git(*args, allowed=(0,)):
    result = subprocess.run(["git", *args], capture_output=True)
    if result.returncode not in allowed:
        raise RuntimeError(f"git {args[0]} exited {result.returncode}")
    return result.stdout

def names(*args):
    return {p.decode("utf-8") for p in git("ls-files", "-z", *args).split(b"\0") if p}

def digest(data):
    return hashlib.sha256(data).hexdigest()

baseline = {}
for line in (vault / "baseline.txt").read_text().splitlines():
    found = re.fullmatch(r"([a-f0-9]{64})  (.+)", line)
    if found:
        baseline[found[2]] = found[1]
head = git("rev-parse", "HEAD").decode().strip()
tracked = names("--modified") | {s.decode() for s in git("diff","--cached","--name-only","-z","HEAD").split(b"\0") if s}
untracked = names("--others","--exclude-standard")
patch = bytearray()
rows = []
for name in sorted(tracked | untracked | baseline.keys()):
    if name.startswith(str(vault) + "/") or name.startswith(str(vault) + "."):
        continue
    path = Path(name)
    if path.name == ".env" or path.name.startswith(".env.") and path.name != ".env.example" or path.is_symlink():
        raise ValueError("Refusing to archive a local environment or symlink")
    final = digest(path.read_bytes()) if path.is_file() else None
    initial = baseline.get(name)
    if name in tracked:
        check = subprocess.run(["git", "cat-file", "-e", "HEAD:" + name], capture_output=True)
        base_sha = digest(git("show", "HEAD:" + name)) if check.returncode == 0 else None
    else:
        base_sha = None
    if name not in baseline:
        initial = base_sha
    if name in baseline:
        origin = "pre-existing; unchanged during window" if initial == final else "pre-existing; additionally edited during window"
    elif base_sha is None:
        origin = "added during window"
    else:
        origin = "tracked; edited during window"
    in_patch = not name.startswith("docs/evidence/")
    rows.append(dict(path=name, origin=origin, headSha256=base_sha, openingSha256=initial, closingSha256=final, includedInSourcePatch=in_patch))
    if in_patch:
        if name in tracked:
            patch.extend(git("diff", "--no-ext-diff", "--no-color", "--binary", "HEAD", "--", name))
        elif path.exists():
            patch.extend(git("diff", "--no-index", "--no-color", "--binary", "--", "/dev/null", name, allowed=(0,1)))
patch_path = output / "worktree-source.patch"
patch_path.write_bytes(patch)
result = dict(head=head, startingLocalChanges=len(baseline),
              sourcePatchSha256=digest(patch), sourcePatchBytes=len(patch),
              scope="Full source difference against HEAD. Pre-existing work is attributed by opening digests. Historical docs/evidence contents are indexed only. This run's evidence and sibling seal are archived separately.",
              files=rows)
(output / "closing-source-files.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps({"files":len(rows),"inPatch":sum(r["includedInSourcePatch"] for r in rows),"patchBytes":len(patch),"sha256":digest(patch),
"preexistingUnchanged":sum(r["origin"]=="pre-existing; unchanged during window" for r in rows)}))
