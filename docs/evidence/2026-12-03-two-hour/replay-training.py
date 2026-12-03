"""Independently recompute this run's frozen classifier scores without loading weights."""
import argparse
import hashlib
import json
import math
import statistics
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
METHODS = ("rules", "naive-bayes", "base", "adapter")
CLASSES = ("missing", "ready", "review")


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text())


def lines(path):
    return [json.loads(s) for s in path.read_text().splitlines() if s]


def graph(reports):
    directory = ROOT / "benchmarks/attachment-triage-v1"
    protocol = read(directory / "protocol.json")
    for name, expected in protocol["files"].items():
        assert sha(directory / name) == expected, name
    cases = read(directory / "transfer-inputs.json")
    labels = read(directory / "simulated-labels.json")
    assert labels["reviewers"] == 0
    ids = [r["id"] for r in cases]
    assert len(ids) == len(set(ids)) == 30
    assert [r["id"] for r in labels["labels"]] == ids
    truth = [r["accepted"] for r in labels["labels"]]
    choices = {}
    unsafe = {}
    for run in reports:
        path = HERE / run
        report = read(path / "report.json")
        assert report["protocolSha256"] == sha(directory / "protocol.json")
        assert report["productionApproved"] is False and report["humanParticipants"] == 0
        choices[run] = {}
        for method in METHODS:
            file = path / (method + ".jsonl")
            assert sha(file) == report["predictions"][method]
            rows = lines(file)
            assert [(r["id"],r["family"]) for r in rows] == [(r["id"],r["family"]) for r in cases]
            assert all(r["method"] == method and r["choice"] in CLASSES for r in rows)
            assert all(math.isfinite(r["durationMs"]) and r["durationMs"] >= 0 for r in rows)
            calls = [r["choice"] for r in rows]
            choices[run][method] = calls
            table = Counter(zip(truth,calls))
            matrix = {a:{b:table[(a,b)] for b in CLASSES} for a in CLASSES}
            bad = [case["id"] for case,actual,got in zip(cases,truth,calls) if actual!="ready" and got=="ready"]
            by_family = {case["family"] for case in cases}
            f1 = statistics.mean(2*table[(k,k)]/(truth.count(k)+calls.count(k)) for k in CLASSES)
            result = {"cases":len(cases),"correct":sum(a==b for a,b in zip(truth,calls)),
                      "familiesAllCorrect":sum(all(a==b for case,a,b in zip(cases,truth,calls) if case["family"]==fam) for fam in by_family),
                      "falseReady":len(bad),"macroF1":f1,"p50Ms":statistics.median(r["durationMs"] for r in rows),"matrix":matrix}
            assert result == report["summary"][method], (run,method)
            if method == "adapter":
                unsafe[run] = bad
        candidate = report["summary"]["adapter"]
        eligible = candidate["correct"] >= max(report["summary"][m]["correct"] for m in METHODS[:-1])
        eligible = eligible and candidate["macroF1"]>report["summary"]["base"]["macroF1"] and not candidate["falseReady"]
        assert eligible == report["eligibleForAnotherSimulatedTrial"]
    return choices,unsafe


def tensor_manifest(path):
    with path.open("rb") as f:
        length = int.from_bytes(f.read(8), "little")
        header = json.loads(f.read(length))
        payload = f.read()
    tensors = {}
    for name,desc in header.items():
        if name == "__metadata__":
            continue
        lo,hi = desc["data_offsets"]
        assert 0 <= lo < hi <= len(payload)
        tensors[name] = {"dtype":desc["dtype"],"shape":desc["shape"],
                         "bytes":hi-lo,"sha256":hashlib.sha256(payload[lo:hi]).hexdigest()}
    return tensors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--original", type=Path, required=True)
    parser.add_argument("--repeat", type=Path, required=True)
    parser.add_argument("--record", type=Path)
    args = parser.parse_args()
    names = ("attachment-transfer-qlora","attachment-qlora-repeat-scores")
    choices,unsafe = graph(names)
    weights = [d/"adapters.safetensors" for d in (args.original,args.repeat)]
    tensors = [tensor_manifest(path) for path in weights]
    cfgs = []
    for directory in [args.original,args.repeat]:
        cfg = read(directory/"adapter_config.json")
        cfgs.append({k:v for k,v in cfg.items() if k!="adapter_path"})
    assert cfgs[0] == cfgs[1]
    assert [sha(p) for p in weights] == [read(HERE/r/"report.json")["adapterSha256"] for r in names]
    result = {"runs":list(names),"seed":cfgs[0]["seed"],"stepsPerRun":cfgs[0]["iters"],
              "rank":cfgs[0]["lora_parameters"]["rank"],"trainableBlocks":cfgs[0]["num_layers"],
              "weightsSha256":[sha(p) for p in weights],"weightsFileIdentical":sha(weights[0])==sha(weights[1]),
              "tensorCount":[len(t) for t in tensors],"tensorShapeTypeAndBytesIdentical":tensors[0]==tensors[1],
              "trainingSettingsMatch":True,"unchangedChoicesOf30":{m:sum(a==b for a,b in zip(choices[names[0]][m],choices[names[1]][m])) for m in METHODS},
              "unsafeReadyIds":unsafe,"measurement":"Two independent optimizations in the same software and hardware environment",
              "realFunds":False,"independentHumanReview":False}
    if args.record:
        with args.record.open("x") as f:
            json.dump(result,f,indent=2)
            f.write("\n")
    print(json.dumps(result,indent=2))


if __name__ == "__main__":
    main()
