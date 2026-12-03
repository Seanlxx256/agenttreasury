"""Prepare or score the fixed, synthetic, product-headed fee-document experiment."""
import argparse
import collections
import hashlib
import json
import math
import re
import statistics
import time
from pathlib import Path

LABELS = {"retry-timeline": "time", "delivery-acceptance": "receipt", "execution-meter": "run",
          "credit-memo": "credit", "clarify-contract": "terms"}
SYSTEM = ("Read the operative text of one supplier fee clause and select the record that finance should request. "
          "Return one word: time (original and repeat times), receipt (customer acknowledgement), run (actual execution evidence), "
          "credit (issued financial adjustment) or terms (missing agreement). Do not decide payment.")
LEXICON = {
    "time": r"\b(?:retry|replay|interval|grace|window|timeout|minutes?|timestamps?|delay|stalled)\b",
    "receipt": r"\b(?:receip[t]|acknowledg\w*|signed|signs?|sign-off|receiv\w*|accept\w*|recipient)\b",
    "run": r"\b(?:worker|execut\w*|runtime|processor|invocation\w*|compute|computation)\b",
    "credit": r"\b(?:credit|adjustment|rebate|concession|reversal|discount|allowance)\b",
    "terms": r"\b(?:appendix|annex|addendum|agreement|amendment|missing|omitted|exhibit)\b"}
def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def write(path, obj):
    with path.open("x",encoding="utf8") as f: json.dump(obj,f,indent=2);f.write("\n")
def resolve_product(case):
    hits=[]
    for clause in case["clauses"]:
        heading,sep,text=clause["text"].partition(":")
        if sep and re.search(r"(?<!\w)"+re.escape(heading.strip())+r"(?!\w)",case["note"],re.I):
            hits.append((clause["id"],text.strip()))
    return hits[0] if len(hits)==1 else (None,None)
def messages(text): return [{"role":"system","content":SYSTEM},{"role":"user","content":text}]
def training_rows(root,split):
    return json.loads((root/(split+"-cases.json")).read_text())
def prepare(args):
    args.output.mkdir(parents=True,exist_ok=False);corpus=args.output/"corpus";corpus.mkdir()
    summary={}
    for split in ("train","valid"):
        rows=training_rows(args.dataset,split);wordings=set()
        with (corpus/(split+".jsonl")).open("x",encoding="utf8") as f:
            for row in rows:
                selected,text=resolve_product(row);assert selected==row["expectedClause"]
                wordings.add(text)
                f.write(json.dumps({"messages":messages(text)+[{"role":"assistant","content":LABELS[row["expected"]]}]})+"\n")
        summary[split]={"rows":len(rows),"uniqueOperativeParagraphs":len(wordings),"sourceSha256":digest(args.dataset/(split+"-cases.json")),
                        "corpusSha256":digest(corpus/(split+".jsonl"))}
    write(args.output/"manifest.json",{"scope":"No held-out rows entered training or validation.","conditions":summary})
    print(json.dumps(summary))
def words(text): return re.findall("[a-z]+",text.lower())
def naive_bayes(train):
    counts={word:collections.Counter() for word in LABELS.values()};vocab=set()
    for row in train:
        _,text=resolve_product(row);tokens=words(text);counts[LABELS[row["expected"]]].update(tokens);vocab.update(tokens)
    def classify(text):
        seen=[t for t in words(text) if t in vocab]
        scores={cls:sum(math.log((hist[t]+1)/(hist.total()+len(vocab))) for t in seen) for cls,hist in counts.items()}
        return max(scores,key=scores.get)
    return classify
def lexical(text):
    ranking=sorted(((len(re.findall(regex,text,re.I)),label) for label,regex in LEXICON.items()),reverse=True)
    return ranking[0][1] if ranking[0][0]>ranking[1][0] else "terms"
def score(args):
    import mlx.core as mx
    from mlx_lm import load
    dataset=json.loads(args.transfer.read_text())["cases"]
    args.output.mkdir(parents=True,exist_ok=False)
    models=[("base",None),("adapter",args.adapter)]
    train=training_rows(args.dataset,"train");nb=naive_bayes(train)
    rows=[]
    for name,path in models:
        model,tok=load(str(args.model),adapter_path=str(path) if path else None,tokenizer_config={"trust_remote_code":False})
        tokens=[tok.encode(w,add_special_tokens=False) for w in LABELS.values()]
        assert all(len(t)==1 for t in tokens) and len({t[0] for t in tokens})==len(LABELS)
        ids=mx.array([t[0] for t in tokens])
        with (args.output/(name+".jsonl")).open("x",encoding="utf8") as f:
            for case in dataset:
                selected,text=resolve_product(case)
                output={};started=time.monotonic()
                if text:
                    prompt=tok.apply_chat_template(messages(text),tokenize=False,add_generation_prompt=True)
                    encoded=tok.encode(prompt,add_special_tokens=False)
                    logits=model(mx.array([encoded]))[0,-1,:][ids].astype(mx.float32);mx.eval(logits)
                    ranked=sorted(zip(LABELS.values(),logits.tolist()),key=lambda p:-p[1])
                    output={"selected":ranked[0][0],"inputTokens":len(encoded),"margin":ranked[0][1]-ranked[1][1],
                            "promptSha256":hashlib.sha256(prompt.encode()).hexdigest()}
                row={"id":case["id"],"method":name,"clause":selected,"expectedClause":case["expectedClause"],"expected":LABELS[case["expected"]],
                     "topic":case["expected"],"lexical":lexical(text) if text else None,"naiveBayes":nb(text) if text else None,
                     "ms":round(1000*(time.monotonic()-started),2),**output}
                rows.append(row);f.write(json.dumps(row)+"\n");f.flush()
        del model;mx.clear_cache()
    summary={}
    for name in ("lexical","naiveBayes","base","adapter"):
        sample=[r for r in rows if r["method"]==(name if name in ("base","adapter") else "base")]
        key="selected" if name in ("base","adapter") else name
        correct=lambda r: r["clause"]==r["expectedClause"] and r.get(key)==r["expected"]
        summary[name]={"n":len(sample),"correct":sum(map(correct,sample)),"abstainedOnScope":sum(r["clause"] is None for r in sample),
                       "byTopic":{topic:sum(correct(r) for r in sample if r["topic"]==topic) for topic in LABELS},
                       "predictions":dict(collections.Counter(r.get(key) for r in sample)),
                       "medianMs":statistics.median(r["ms"] for r in sample) if name in ("base","adapter") else None}
    assert resolve_product({"clauses":[{"id":"1","text":"Scan: First."},{"id":"2","text":"Feed: Second."}],"note":"Scan and Feed."})==(None,None)
    assert resolve_product({"clauses":[{"id":"1","text":"Scan: First."}],"note":"Different service."})==(None,None)
    write(args.output/"report.json",{"scope":"Synthetic product-headed agreements only. Failure to identify exactly one product yields abstention. No external labels or money.",
        "transferSha256":digest(args.transfer),"baseManifestSha256":digest(args.model/"download-manifest.json"),
        "adapterSha256":digest(args.adapter/"adapters.safetensors"),"summary":summary})
    print(json.dumps(summary))
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("action",choices=["prepare","score"])
    for key in ("output","dataset","model","adapter","transfer"):p.add_argument("--"+key,type=Path,required=key in ("output","dataset"))
    args=p.parse_args();prepare(args) if args.action=="prepare" else score(args)
