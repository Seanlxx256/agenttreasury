"""Compare the same pinned MLX weights with and without an adapter on immutable synthetic cases."""
import argparse
import hashlib
import json
import statistics
import time
from pathlib import Path
import mlx.core as mx
from mlx_lm import load


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def score(cases, model_dir, adapter, out):
    model, tokenizer = load(str(model_dir), adapter_path=str(adapter) if adapter else None,
                            tokenizer_config={"trust_remote_code":False})
    options=[tokenizer.encode(chr(ord("A")+i),add_special_tokens=False) for i in range(15)]
    assert all(len(i)==1 for i in options) and len({i[0] for i in options})==15
    ids=mx.array([i[0] for i in options])
    rows=[]
    with out.open("x",encoding="utf8") as stream:
        for case in cases:
            # The model sees these messages only. Gold answers and families enter the score below.
            text=tokenizer.apply_chat_template(case["messages"],tokenize=False,add_generation_prompt=True)
            encoded=tokenizer.encode(text,add_special_tokens=False)
            start=time.monotonic()
            scores=model(mx.array([encoded]))[0,-1,:][ids].astype(mx.float32)
            mx.eval(scores)
            values=scores.tolist()
            rank=sorted(range(15), key=lambda i: values[i], reverse=True)
            pred=chr(ord("A")+rank[0])
            gold=ord(case["answer"])-ord("A")
            row={"case":case["id"],"family":case["family"],"promptSha256":hashlib.sha256(text.encode()).hexdigest(),
                 "inputTokens":len(encoded),"expected":case["answer"],"selected":pred,
                 "correct":pred==case["answer"],"rightClause":rank[0]//5==gold//5,"rightDocument":rank[0]%5==gold%5,
                 "top3":[chr(ord("A")+i) for i in rank[:3]],"topMargin":values[rank[0]]-values[rank[1]],
                 "inferenceMs":round((time.monotonic()-start)*1000,2)}
            stream.write(json.dumps(row)+"\n");stream.flush();rows.append(row)
    return rows


def main(args):
    manifest=json.loads((args.dataset/"manifest.json").read_text())
    test=args.dataset/"test-cases.json"
    if sha(test)!=manifest["splits"]["test"]["sha256"]:raise ValueError("Frozen test checksum changed")
    cases=json.loads(test.read_text())
    args.output.mkdir(parents=True,exist_ok=False)
    results={}
    for name,adapter in [("base",None),("adapter",args.adapter)]:
        results[name]=score(cases,args.model,adapter,args.output/(name+".jsonl"))
        mx.clear_cache()
    rows=list(zip(results["base"],results["adapter"]))
    assert all(a["promptSha256"]==b["promptSha256"] and a["case"]==b["case"] for a,b in rows)
    def summarize(items):
        fields=["correct","rightClause","rightDocument"]
        return {"count":len(items),**{k:sum(r[k] for r in items) for k in fields},
                "medianInferenceMs":statistics.median(r["inferenceMs"] for r in items),
                "families":{f:{"correct":sum(r["correct"] for r in items if r["family"]==f),"count":sum(r["family"]==f for r in items)}
                            for f in sorted({r["family"] for r in items})}}
    summary={"scope":"Synthetic closed-choice selection only. No operator, live fee, text generation, free tool calling or monetary decision.",
             "adapterSha256":sha(args.adapter/"adapters.safetensors"),"modelManifestSha256":sha(args.model/"download-manifest.json"),
             "testSha256":sha(test),"summary":{k:summarize(v) for k,v in results.items()},
             "paired":{"bothCorrect":sum(a["correct"] and b["correct"] for a,b in rows),"baseOnly":sum(a["correct"] and not b["correct"] for a,b in rows),
                       "adapterOnly":sum(b["correct"] and not a["correct"] for a,b in rows),"bothWrong":sum(not a["correct"] and not b["correct"] for a,b in rows)}}
    (args.output/"report.json").write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps({k:[v["correct"],v["count"]] for k,v in summary["summary"].items()}))

if __name__=="__main__":
    p=argparse.ArgumentParser()
    for k in ["model","adapter","dataset","output"]:p.add_argument("--"+k,type=Path,required=True)
    main(p.parse_args())
