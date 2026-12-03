"""Inspect the original training/validation representation without ever reading test labels."""
import argparse
import collections
import hashlib
import json
from pathlib import Path
from transformers import AutoTokenizer

def inspect(data, model, max_length):
    tok = AutoTokenizer.from_pretrained(str(model), local_files_only=True, trust_remote_code=False)
    report = {}
    for split in ("train", "valid"):
        raw = (data / "corpus" / (split + ".jsonl")).read_bytes()
        values = [json.loads(line) for line in raw.decode().splitlines()]
        records = []
        for row in values:
            messages = row["messages"]
            full = tok.apply_chat_template(messages, tokenize=True, return_dict=False)
            prompt = tok.apply_chat_template(messages[:-1], tokenize=True, add_generation_prompt=True, return_dict=False)
            answer = messages[-1]["content"]
            expected = tok.encode(answer, add_special_tokens=False)
            actual = list(full[len(prompt): min(len(full), max_length)])
            records.append({"target": answer, "length": len(full), "prompt": len(prompt),
                            "samePrefix": list(full[:len(prompt)]) == list(prompt),
                            "targetAvailable": actual[:len(expected)] == expected,
                            "supervisedTokens": len(actual)})
        report[split] = {"n": len(records), "inputSha256": hashlib.sha256(raw).hexdigest(),
                         "longestFullSequence": max(r["length"] for r in records),
                         "truncatedRows": sum(r["length"] > max_length for r in records),
                         "generationPrefixMatches": sum(r["samePrefix"] for r in records),
                         "targetAvailable": sum(r["targetAvailable"] for r in records),
                         "supervisedTokenDistribution": dict(collections.Counter(r["supervisedTokens"] for r in records)),
                         "labelHistogram": dict(sorted(collections.Counter(r["target"] for r in records).items()))}
    return {"scope": "Training and validation only. No held-out probe, model update or causal claim about overfitting.",
            "sequenceLimit": max_length, "splits": report}

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("data", "model", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--max-length", type=int, default=384)
    args = parser.parse_args()
    result = inspect(args.data, args.model, args.max_length)
    with args.output.open("x", encoding="utf8") as output:
        json.dump(result, output, indent=2)
        output.write("\n")
    print(json.dumps(result["splits"]))
