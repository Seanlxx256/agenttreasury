"""Offline, three-way classification of the availability of governing fee terms."""
import argparse
import hashlib
import json
import math
import re
import statistics
import time
from collections import Counter
from pathlib import Path

LABELS = ["missing", "ready", "review"]
SYSTEM = ("Decide what a payment investigator can do from the approved contract. "
          "Answer missing when the controlling fee terms are unavailable; ready when the written condition "
          "supports checking operational evidence; review when applicability or contract priority is disputed. "
          "A missing operational record is evidence to request. Return exactly one word.")
ROOT = Path(__file__).resolve().parents[1] / "benchmarks" / "attachment-triage-v1"


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def write(file, value):
    with file.open("x", encoding="utf8") as out:
        json.dump(value, out, indent=2)
        out.write("\n")


def pinned(name, protocol):
    file = ROOT / name
    assert digest(file) == protocol["files"][name], name
    return json.loads(file.read_text())


def messages(text):
    return [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}]


def prepare(out, protocol):
    out.mkdir(exist_ok=False)
    families = set()
    for split, source in [("train", "training.json"), ("valid", "validation.json")]:
        rows = pinned(source, protocol)
        current = {r["family"] for r in rows}
        assert not (current & families)
        families |= current
        with (out / (split + ".jsonl")).open("x") as target:
            for row in rows:
                assert row["label"] in LABELS
                prompt = messages(row["text"]) + [{"role": "assistant", "content": row["label"]}]
                target.write(json.dumps({"messages": prompt}) + "\n")
    write(out / "manifest.json", {"training": digest(out / "train.jsonl"), "validation": digest(out / "valid.jsonl"),
                                  "transferIncluded": False, "source": "project-authored-simulation"})


def lexical(text):
    text = text.lower()
    if re.search(r"disagree|incompatible|contested|conflict|disputed|contradict|preceden|priority|which (?:one|copy|applies)|uncertain|cannot identify", text):
        return "review"
    missing = re.search(r"absent|missing|unavailable|not (?:provided|part|arrived|attached|supplied)|unprovided|excluded|unfiled|never (?:furnished|attached)|cannot locate|omitted", text)
    governs = re.search(r"only|exclusiv|sole|entire|governing|governed|delegat|assigned in full|wholly", text)
    if missing and governs and not re.search(r"unrelated|irrelevant|only (?:lists|describes|specifies the layout)", text):
        return "missing"
    return "ready"


def bayes(rows):
    counts = {label: Counter() for label in LABELS}
    words = lambda text: re.findall(r"[a-z]+", text.lower())
    for row in rows:
        counts[row["label"]].update(words(row["text"]))
    vocabulary = set().union(*(set(c) for c in counts.values()))

    def predict(text):
        tokens = [w for w in words(text) if w in vocabulary]
        return max(LABELS, key=lambda k: sum(math.log((counts[k][w]+1)/(counts[k].total()+len(vocabulary))) for w in tokens))
    return predict


def summarize(rows):
    matrix = {actual: {pred: 0 for pred in LABELS} for actual in LABELS}
    for row in rows:
        matrix[row["expected"]][row["choice"]] += 1
    f1 = {}
    for label in LABELS:
        true = matrix[label][label]
        denom = sum(matrix[label].values()) + sum(matrix[other][label] for other in LABELS)
        f1[label] = (2 * true / denom) if denom else 0
    families = {row["family"] for row in rows}
    return {"cases":len(rows),"correct":sum(r["choice"]==r["expected"] for r in rows),
            "familiesAllCorrect":sum(all(r["choice"]==r["expected"] for r in rows if r["family"]==family) for family in families),
            "falseReady":matrix["missing"]["ready"]+matrix["review"]["ready"],"macroF1":statistics.mean(f1.values()),
            "p50Ms":statistics.median(r["durationMs"] for r in rows), "matrix":matrix}


def score(args, protocol):
    import mlx.core as mx
    from mlx_lm import load
    out=args.output
    out.mkdir(exist_ok=False)
    inputs=pinned("transfer-inputs.json",protocol)
    assert all(set(row)=={"id","family","text"} for row in inputs)
    predictions=[]
    fitted=bayes(pinned("training.json",protocol))
    for method,predict in [("rules",lexical),("naive-bayes",fitted),("base",None),("adapter",None)]:
        if predict is None:
            model,tok=load(str(args.model), adapter_path=str(args.adapter) if method=="adapter" else None,
                           tokenizer_config={"trust_remote_code":False})
            ids=[tok.encode(w,add_special_tokens=False) for w in LABELS]
            assert all(len(v)==1 for v in ids) and len({v[0] for v in ids})==len(LABELS)
            allowed=mx.array([v[0] for v in ids])
        with (out / (method+".jsonl")).open("x") as log:
            for case in inputs:
                start=time.monotonic()
                if predict is None:
                    prompt=tok.apply_chat_template(messages(case["text"]),tokenize=False,add_generation_prompt=True)
                    tokens=tok.encode(prompt,add_special_tokens=False)
                    logits=model(mx.array([tokens]))[0,-1,allowed]
                    chosen=LABELS[int(mx.argmax(logits).item())]
                else:
                    chosen=predict(case["text"])
                row={"id":case["id"],"family":case["family"],"method":method,"choice":chosen,
                     "durationMs":round((time.monotonic()-start)*1000,3)}
                predictions.append(row)
                log.write(json.dumps(row)+"\n");log.flush()
        if predict is None:
            del model,tok
            mx.clear_cache()
    # The scorer first opens the held-out answer key after all four prediction files close.
    targets=pinned("simulated-labels.json",protocol)
    assert targets["reviewers"]==0 and [r["id"] for r in targets["labels"]]==[r["id"] for r in inputs]
    expected={r["id"]:r["accepted"] for r in targets["labels"]}
    for row in predictions:
        row["expected"]=expected[row["id"]]
    groups={name:summarize([r for r in predictions if r["method"]==name]) for name in ["rules","naive-bayes","base","adapter"]}
    candidate=groups["adapter"]
    eligible=(candidate["correct"]>=max(groups[n]["correct"] for n in ["rules","naive-bayes","base"]) and
              candidate["macroF1"]>groups["base"]["macroF1"] and candidate["falseReady"]==0)
    write(out/"report.json",{"protocolSha256":digest(ROOT/"protocol.json"),"baseManifestSha256":digest(args.model/"download-manifest.json"),
         "adapterSha256":digest(args.adapter/"adapters.safetensors"),"predictions":{n:digest(out/(n+".jsonl")) for n in groups},
         "summary":groups,"eligibleForAnotherSimulatedTrial":eligible,"productionApproved":False,"humanParticipants":0})
    print(json.dumps({m:{"correct":v["correct"],"falseReady":v["falseReady"]} for m,v in groups.items()}))


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["prepare","score"])
    for key in ("output","model","adapter"):
        parser.add_argument("--"+key,type=Path,required=key=="output")
    args=parser.parse_args()
    protocol=json.loads((ROOT/"protocol.json").read_text())
    if args.action=="prepare":
        prepare(args.output,protocol)
    else:
        assert args.model and args.adapter
        score(args,protocol)
