"""Compare a validation-chosen ready gate with the frozen attachment adapter."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

spec = importlib.util.spec_from_file_location("attachment_study", Path(__file__).with_name("attachment-triage-study.py"))
study = importlib.util.module_from_spec(spec)
spec.loader.exec_module(study)
root = study.ROOT.parent / "attachment-selective-transfer-v1"


def pinned(name, protocol):
    path = root / name
    assert study.digest(path) == protocol["files"][name]
    return json.loads(path.read_text())


def decide(row, threshold):
    if row["model"] != "ready":
        return row["model"]
    if row["rule"] != "ready" or threshold is None or row["margin"] < threshold:
        return "abstain"
    return "ready"


def summarize(rows):
    ready = sum(r["choice"] == "ready" for r in rows)
    actual_ready = sum(r["label"] == "ready" for r in rows)
    correct_ready = sum(r["choice"] == r["label"] == "ready" for r in rows)
    abstain = sum(r["choice"] == "abstain" for r in rows)
    return {"cases":len(rows), "exact":sum(r["choice"] == r["label"] for r in rows),
            "trueReady":correct_ready, "falseReady":ready-correct_ready, "abstentions":abstain,
            "readyPrecision":correct_ready/ready if ready else None, "readyRecall":correct_ready/actual_ready,
            "nonAbstentionCoverage":(len(rows)-abstain)/len(rows)}


def results(raw, targets, threshold):
    methods = {"rules":lambda r:r["rule"], "raw-adapter":lambda r:r["model"],
               "agreement-only":lambda r:decide(r,0), "calibrated-agreement":lambda r:decide(r,threshold),
               "always-review":lambda r:"abstain"}
    assert targets["reviewers"] == 0 and [r["id"] for r in targets["labels"]] == [r["id"] for r in raw]
    return {method:summarize([{**r,"label":label["accepted"],"choice":fn(r)} for r,label in zip(raw,targets["labels"])])
            for method,fn in methods.items()}


def select_threshold(rows, grid):
    trials = []
    for threshold in grid:
        m = summarize([{**r,"choice":decide(r,threshold)} for r in rows])
        trials.append({"threshold":threshold,"trueReady":m["trueReady"],"falseReady":m["falseReady"]})
    eligible = [r for r in trials if r["falseReady"] == 0 and r["trueReady"] >= 2]
    chosen = max(eligible,key=lambda v:(v["trueReady"],v["threshold"]))["threshold"] if eligible else None
    return {"threshold":chosen,"grid":trials,"validation":rows}


def main(args):
    protocol = json.loads((root/"protocol.json").read_text())
    previous = json.loads((study.ROOT/"protocol.json").read_text())
    if args.verify:
        calibration = json.loads((args.output/"calibration.json").read_text())
        assert calibration == select_threshold(calibration["validation"],protocol["thresholds"])
        raw = [json.loads(line) for line in (args.output/"predictions.jsonl").read_text().splitlines()]
        report = json.loads((args.output/"report.json").read_text())
        assert study.digest(args.output/"calibration.json")==report["calibrationSha256"]
        assert study.digest(args.output/"predictions.jsonl")==report["traceSha256"]
        assert study.digest(root/"protocol.json")==report["protocolSha256"]
        inputs = pinned("inputs.json",protocol)
        assert [(v["id"],v["family"]) for v in raw]==[(v["id"],v["family"]) for v in inputs]
        assert results(raw,pinned("simulated-labels.json",protocol),calibration["threshold"])==report["summary"]
        print("Verified calibration, transfer prediction hashes and selective metrics.");return
    import mlx.core as mx
    from mlx_lm import load
    args.output.mkdir(exist_ok=False)
    model,tok=load(str(args.model),adapter_path=str(args.adapter),tokenizer_config={"trust_remote_code":False})
    ids=[tok.encode(w,add_special_tokens=False) for w in study.LABELS]
    assert all(len(x)==1 for x in ids) and len({x[0] for x in ids})==3
    allowed=mx.array([x[0] for x in ids])

    def observe(text):
        prompt=tok.apply_chat_template(study.messages(text),tokenize=False,add_generation_prompt=True)
        tokens=tok.encode(prompt,add_special_tokens=False)
        scores=model(mx.array([tokens]))[0,-1,allowed].tolist()
        ordered=sorted(range(len(scores)),key=lambda k:-scores[k])
        return {"rule":study.lexical(text),"model":study.LABELS[ordered[0]],"margin":scores[ordered[0]]-scores[ordered[1]],
                "textSha256":hashlib.sha256(text.encode()).hexdigest()}

    by_family={}
    for row in sorted(study.pinned("validation.json",previous),key=lambda r:len(r["text"])):
        by_family.setdefault(row["family"],row)
    assert len(by_family)==9
    validation=[{"family":r["family"],"label":r["label"],**observe(r["text"])} for r in by_family.values()]
    calibration=select_threshold(validation,protocol["thresholds"])
    study.write(args.output/"calibration.json",calibration)
    raw=[]
    with (args.output/"predictions.jsonl").open("x") as log:
        for row in pinned("inputs.json",protocol):
            value={"id":row["id"],"family":row["family"],**observe(row["text"])}
            raw.append(value);log.write(json.dumps(value)+"\n");log.flush()
    summary=results(raw,pinned("simulated-labels.json",protocol),calibration["threshold"])
    assessed=summary["calibrated-agreement"]
    study.write(args.output/"report.json",{"protocolSha256":study.digest(root/"protocol.json"),
        "adapterSha256":study.digest(args.adapter/"adapters.safetensors"),"traceSha256":study.digest(args.output/"predictions.jsonl"),
        "calibrationSha256":study.digest(args.output/"calibration.json"),"summary":summary,
        "eligibleForAnotherSimulatedTrial":assessed["falseReady"]==0 and assessed["trueReady"]>=4,
        "productionApproved":False,"humanParticipants":0})
    print(json.dumps({"threshold":calibration["threshold"],"summary":summary}))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--model",type=Path)
    parser.add_argument("--adapter",type=Path)
    parser.add_argument("--verify",action="store_true")
    main(parser.parse_args())
