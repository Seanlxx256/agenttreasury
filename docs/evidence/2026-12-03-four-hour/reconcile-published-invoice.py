"""Recompute the training invoice independently of the TypeScript app and its database."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from decimal import Decimal

p=argparse.ArgumentParser()
p.add_argument("--trial",type=Path,required=True)
p.add_argument("--output",type=Path,required=True)
args=p.parse_args(); source_hashes={}
def load(name):
    raw=(args.trial/(name+".json")).read_bytes();source_hashes[name]=hashlib.sha256(raw).hexdigest();return json.loads(raw)
invoice=load("synthetic-statement"); cash=load("spend-activity"); dashboard=load("organization-spending")
assert len({row["lineId"] for row in invoice["lines"]})==len(invoice["lines"])
assert len({row["paymentReference"] for row in cash})==len(cash)
assert len({row["requestId"] for row in cash})==len(cash)
claims=defaultdict(list)
for line in invoice["lines"]:claims[line["requestId"]].append(line)
paid={row["requestId"]:int(row["amountUnits"]) for row in cash}
assert all(row["network"]==dashboard["network"] and row["kind"]=="payment" for row in cash)
assert all(dashboard["from"]<=row["postedAt"][:10]<dashboard["until"] for row in cash)
exceptions=[];matched=0
for req in sorted(set(claims)|set(paid)):
    lines=claims.get(req,[]); gross=sum(int(line["amount"]) for line in lines)
    if not lines:reason="buyer-payment-without-invoice-line"
    elif req not in paid:reason="invoice-line-without-buyer-payment"
    elif len(lines)>1:reason="two-invoice-lines-for-one-buyer-payment"
    elif gross!=paid[req]:reason="one-invoice-line-exceeds-buyer-payment" if gross>paid[req] else "one-invoice-line-below-buyer-payment"
    else:matched+=1;continue
    exceptions.append({"requestId":req,"lineIds":[row["lineId"] for row in lines],"reason":reason,
      "claimedAtomic":str(gross) if lines else None,"postedAtomic":str(paid[req]) if req in paid else None})
def units(n):return format(Decimal(n)/Decimal(10**6),".6f")
gross=sum(int(line["amount"]) for line in invoice["lines"]);ledger=sum(paid.values())
assert (str(gross),str(ledger),len(exceptions))==(dashboard["bills"][0]["billed"],dashboard["totals"]["posted"],dashboard["totals"]["unresolvedBillGroups"])
assert (gross,ledger,matched,len(exceptions))==(101000,99000,96,4)
result={"passed":True,"scope":"Recomputation on synthetic January data only; a difference is an inquiry, not an entitlement or refund authorization.",
 "inputSha256":source_hashes,"organization":dashboard["organizationId"],"network":dashboard["network"],"invoiceRows":len(invoice["lines"]),
 "buyerPayments":len(paid),"grossClaimUSDC":units(gross),"postedUSDC":units(ledger),"claimMinusCashUSDC":units(gross-ledger),
 "deliveredServices":dict(Counter(r["service"] for r in cash if r["delivery"]=="verified")),"exactlyMatchedSubjects":matched,
 "exceptions":exceptions,"reconcilesToDashboard":True}
args.output.write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps({k:result[k] for k in ("invoiceRows","buyerPayments","grossClaimUSDC","postedUSDC","claimMinusCashUSDC","exactlyMatchedSubjects","deliveredServices")}))
