"""Download the explicitly pinned public quantized model without authentication or remote model code."""
import argparse
import hashlib
import json
import os
import tempfile
import urllib.request
from pathlib import Path

MODEL = "mlx-community/Qwen2.5-0.5B-Instruct-4bit"
REVISION = "a5339a4131f135d0fdc6a5c8b5bbed2753bbe0f3"
FILES = {"config.json", "model.safetensors", "model.safetensors.index.json", "tokenizer.json",
         "tokenizer_config.json", "special_tokens_map.json", "added_tokens.json", "vocab.json", "merges.txt"}


def fetch(directory):
    directory.mkdir(parents=True, exist_ok=True)
    metadata_url = f"https://huggingface.co/api/models/{MODEL}/revision/{REVISION}?blobs=true"
    with urllib.request.urlopen(metadata_url, timeout=30) as response:
        metadata = json.load(response)
    assert metadata["sha"] == REVISION
    files = {i["rfilename"]: i for i in metadata["siblings"]}
    manifest = {}
    for name in sorted(FILES):
        info = files[name]
        if not 0 < info["size"] <= 600_000_000:
            raise ValueError(f"Unexpected size for {name}")
        target = directory / name

        def checksum(path):
            sha = hashlib.sha256()
            git = hashlib.sha1(f"blob {info['size']}\0".encode())
            with path.open("rb") as data:
                while chunk := data.read(1024 * 1024):
                    sha.update(chunk)
                    git.update(chunk)
            if path.stat().st_size != info["size"]:
                raise ValueError(f"Incomplete file: {name}")
            expected = info.get("lfs", {}).get("sha256")
            if expected and sha.hexdigest() != expected or not expected and git.hexdigest() != info["blobId"]:
                raise ValueError(f"Checksum disagreement: {name}")
            return sha.hexdigest()

        if not target.exists():
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as partial:
                path = Path(partial.name)
                try:
                    with urllib.request.urlopen(f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}", timeout=60) as response:
                        while chunk := response.read(1024 * 1024):
                            if partial.tell() + len(chunk) > info["size"]:
                                raise ValueError(f"Excess content: {name}")
                            partial.write(chunk)
                    partial.flush()
                    checksum(path)
                    os.replace(path, target)
                finally:
                    path.unlink(missing_ok=True)
        manifest[name] = {"sha256": checksum(target), "bytes": info["size"]}
        print(f"Verified {name} ({info['size']} bytes)", flush=True)
    (directory / "download-manifest.json").write_text(json.dumps({"model": MODEL, "revision": REVISION, "files": manifest}, indent=2)+"\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", type=Path, required=True)
    fetch(parser.parse_args().directory)
