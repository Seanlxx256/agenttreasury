"""Verify every CRC and SHA-256 of an owner archive. Uses only the Python standard library."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

def inspect(path):
    sha = lambda b: hashlib.sha256(b).hexdigest()
    with ZipFile(path) as archive:
        names = archive.namelist()
        assert len(set(names)) == len(names)
        assert all(not PurePosixPath(n).is_absolute() and ".." not in PurePosixPath(n).parts for n in names)
        assert archive.testzip() is None
        manifest = json.loads(archive.read("file-manifest.json"))
        assert set(names) == set(manifest["files"]) | {"file-manifest.json"}
        for name, expected in manifest["files"].items():
            data = archive.read(name)
            assert len(data) == expected["bytes"] and sha(data) == expected["sha256"], name
        seal_name = "agenttreasury/docs/evidence/2026-12-03-two-hour.manifest.json"
        nested = json.loads(archive.read(seal_name))
        for entry in nested["files"]:
            key = seal_name.removesuffix(".manifest.json") + "/" + entry["path"]
            assert manifest["files"][key]["sha256"] == entry["sha256"], key
    return {"sha256": sha(path.read_bytes()), "bytes": path.stat().st_size, "members": len(names),
            "manifestMembersHashed": len(manifest["files"]), "nestedEvidenceFiles": len(nested["files"]),
            "evidenceSealSha256": manifest["files"][seal_name]["sha256"],
            "crcAndAllMemberDigestsVerified": True}

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("archive", type=Path)
    p.add_argument("--receipt", type=Path)
    args = p.parse_args()
    checked = inspect(args.archive)
    if args.receipt:
        previous = json.loads(args.receipt.read_text())
        assert all(previous[key] == value for key, value in checked.items())
    print(json.dumps(checked, indent=2))
