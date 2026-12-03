"""Construct a second explicitly synthetic opinion solely to exercise adjudication categories."""
import argparse
import json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument("--input",required=True,type=Path);p.add_argument("--output",required=True,type=Path);a=p.parse_args()
form=json.loads(a.input.read_text());assert form["reviewer"]["relationship"]=="simulation"
form["reviewer"]["pseudonym"]="second-mechanical-simulation"
form["reviewer"]["usedModelAssistance"]=True;form["reviewer"]["sawPriorResults"]=True
for i in range(3):
    review=form["cases"][i]["review"];review["rationale"]="Mechanical comparison exercise only. This alternate response is deliberately constructed."
form["cases"][0]["review"]["acceptable"].append({"outcome":"contact-merchant","sources":["delivery"]})
form["cases"][1]["review"]["acceptable"]=[{"outcome":"review-missing-evidence","sources":["gateway"]}]
form["cases"][2]["review"]["acceptable"]=[{"outcome":"review-conflict","sources":["delivery"]}]
with a.output.open("x") as f:json.dump(form,f,indent=2);f.write("\n")
print("Synthetic pair prepared. No reviewer identities or human decisions acquired.")
