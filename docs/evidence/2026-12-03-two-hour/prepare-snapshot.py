"""Stage public application inputs for a clean, credential-free Node build."""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("destination", type=Path)
parser.add_argument("receipt", type=Path)
args = parser.parse_args()
root = Path.cwd()
args.destination.mkdir(parents=True, exist_ok=False)
directories = {"src", "test", "scripts", "console", "db", "benchmarks", ".github", "docs"}
root_files = {"package.json", "package-lock.json", "tsconfig.json", "README.md", ".dockerignore", "Dockerfile", "compose.operations.yaml"}
raw = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"])
receipt = {}
for name in raw.decode().strip("\0").split("\0"):
    path = Path(name)
    if path.parts[0] not in directories and name not in root_files:
        continue
    if any(part.startswith(".env") for part in path.parts):
        continue
    if path.parts[:2] == ("docs", "evidence") and path.parts[2].startswith("2026-12-03-"):
        continue
    source = root / path
    if not source.is_file() or source.is_symlink():
        continue
    dest = args.destination / path
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)
    receipt[name] = hashlib.sha256(dest.read_bytes()).hexdigest()
with args.receipt.open("x") as out:
    json.dump({"root": str(args.destination), "files": receipt}, out, indent=2)
    out.write("\n")
print(f"Staged {len(receipt)} source files without dependencies, build output or environment files.")
