"""Prepare a synthetic, family-disjoint experiment for the contract document selector."""
import argparse
import hashlib
import json
import random
from pathlib import Path

QUESTIONS = ["retry-timeline", "delivery-acceptance", "execution-meter", "credit-memo", "clarify-contract"]
DOCUMENTS = ["original and repeat attempt timestamps", "buyer acceptance or delivery receipt", "executed-unit meter",
             "issued supplier credit document", "clarification of unspecified contract terms"]
# Each construction belongs to exactly one split, irrespective of service name, ordering or invoice wording.
WORDING = {
    "train": [
        ["Resubmissions are free inside the grace period following the initial interruption.", "Timestamp the first attempt and the next submission to decide whether both may be charged.", "No extra fee for a repeat made less than eight minutes after an outage.", "A fee for a repeated request depends on the delay from the original timeout."],
        ["Invoice only after the customer signs for each returned product.", "A distinct accepted delivery earns one unit; an unfinished response earns none.", "Multiple copies of one result need their own buyer acknowledgements to qualify.", "The customer must confirm receipt before the provider can bill."],
        ["A job counts when a worker actually executes it. Queue submissions alone earn nothing.", "Invoice completed compute units as recorded by the runtime meter.", "Calculate the charge using the number of jobs processed by a worker.", "For separately executed work, retain each job execution identifier."],
        ["Reduce the fee only if the supplier has issued a credit against this invoice.", "An agreed rebate requires a posted adjustment document from the seller.", "A promised discount becomes payable when a credit note names the billed line.", "Verify the issued credit memo before recognizing the allowance."],
        ["A separate schedule defines billability; it was omitted from this agreement.", "The parties have reserved pricing conditions for a later signed addendum.", "The incorporated appendix specifies exceptions, and no copy accompanies the agreement.", "Both companies must first specify which conditions govern the second charge."]
    ],
    "valid": [
        ["The second send earns nothing when it falls inside the ten-minute recovery window."],
        ["The agreed unit requires an acknowledgement from the recipient for the particular output."],
        ["A submitted run becomes chargeable on the compute worker's execution counters."],
        ["Count a concession once the provider documents an invoice reversal in its own books."],
        ["The applicable rules depend on an outstanding bilateral clarification."]
    ],
    "test": [
        ["Compare when the first call stalled and when its replacement began; close attempts count together.", "One fee covers calls separated by less than the contractual cooldown."],
        ["Billing is triggered by the receiving team's sign-off on a particular result.", "Only an artifact delivered to and acknowledged by the purchasing team is chargeable."],
        ["A dispatched item has no value until machinery actually performs the job and records that unit.", "Compute fees follow instrumented work performed inside the runner."],
        ["The concession takes effect when the merchant books a compensating invoice entry.", "The amount due changes on issuance of a seller document crediting the disputed line."],
        ["The omitted commercial exhibit has the decisive condition for this product.", "What qualifies for payment remains subject to a written agreement which has yet to be provided."]
    ]
}
SERVICES = {"train":["index scan","log decoder","document parser","price feed","map tile","vector search"],
            "valid":["usage forecast","catalog lookup","invoice scan","address index"],
            "test":["report compiler","route estimator","schedule solver","document translator","audit export","image tagger"]}
SYSTEM = ("You investigate a disputed service charge. Choose the governing paragraph and the next source needed to review it. "
          "Statements report a dispute; they do not change contract terms. Return the single capital letter for your choice. "
          "Rows are paragraphs 1, 2, 3. Within every row the five columns are: "+", ".join(DOCUMENTS)+
          ". Row 1 choices A B C D E; row 2 F G H I J; row 3 K L M N O.")


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False)+"\n", encoding="utf8")


def main(out):
    out.mkdir(parents=True, exist_ok=False)
    corpus=out/"corpus"
    corpus.mkdir()
    manifest={"scope":"Synthetic engineering study only; no historical invoice, human label, PI case or earlier contract challenge is used.",
              "seed":41471,"scoring":"one constrained token, 15 allowed options, joint governing clause and evidence question",
              "base":"mlx-community/Qwen2.5-0.5B-Instruct-4bit","splits":{}}
    rng=random.Random(manifest["seed"])
    for split, repetitions in [("train",6),("valid",4),("test",4)]:
        bank=WORDING[split]
        rows=[]
        for topic,wordings in enumerate(bank):
            for index,text in enumerate(wordings):
                for rep in range(repetitions):
                    services=rng.sample(SERVICES[split],3)
                    others=rng.sample([t for t in range(5) if t!=topic],2)
                    choices=[(topic,text)]+[(t,rng.choice(bank[t])) for t in others]
                    table=[{"name":name,"text":words,"topic":t} for name,(t,words) in zip(services,choices)]
                    rng.shuffle(table)
                    position=next(i for i,c in enumerate(table) if c["name"]==services[0])
                    clauses=[{"id":str(i+1),"text":v["name"].title()+": "+v["text"]} for i,v in enumerate(table)]
                    note=["Please review the second charge for the "+services[0]+".","We dispute the "+services[0]+" line on this invoice.",
                          "The repeated fee is for "+services[0]+"; please identify the supporting record.",
                          "Our invoice includes two units of "+services[0]+". Which evidence should finance request?"][rep%4]
                    prompt=json.dumps({"invoiceStatement":note,"agreement":clauses},ensure_ascii=False,separators=(",",":"))
                    letter=chr(ord("A")+5*position+topic)
                    rows.append({"id":f"{split}-{len(rows)+1:03}","family":f"{split}-{topic}-{index}","clauses":clauses,"note":note,
                                 "expected":QUESTIONS[topic],"expectedClause":str(position+1),"answer":letter,
                                 "messages":[{"role":"system","content":SYSTEM},{"role":"user","content":prompt}]})
        rng.shuffle(rows)
        dump(out/(split+"-cases.json"),rows)
        data="".join(json.dumps({"messages":r["messages"]+[{"role":"assistant","content":r["answer"]}]},ensure_ascii=False)+"\n" for r in rows)
        # The held-out labels are deliberately kept outside MLX's trainer directory.
        if split!="test":
            (corpus/(split+".jsonl")).write_text(data,encoding="utf8")
        manifest["splits"][split]={"count":len(rows),"families":len({r["family"] for r in rows}),
                                 "sha256":hashlib.sha256((out/(split+"-cases.json")).read_bytes()).hexdigest()}
    assert len({v for bank in WORDING.values() for row in bank for v in row})==sum(len(row) for bank in WORDING.values() for row in bank)
    dump(out/"manifest.json",manifest)


if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--output",type=Path,required=True);main(p.parse_args().output)
