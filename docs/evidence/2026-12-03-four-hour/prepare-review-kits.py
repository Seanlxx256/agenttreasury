"""Release exactly one blind offline form per recipient, with reproducible archive members."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from html.parser import HTMLParser

p=argparse.ArgumentParser()
p.add_argument("--vault", required=True, type=Path)
p.add_argument("--output", required=True, type=Path)
p.add_argument("--manifest", required=True, type=Path)
a=p.parse_args()
a.output.mkdir(exist_ok=False)
def sha(data):return hashlib.sha256(data).hexdigest()
class Packet(HTMLParser):
    def __init__(self, key):
        super().__init__();self.key=key;self.in_source=False;self.chunks=[]
    def handle_starttag(self,tag,attrs):
        if tag=="script" and dict(attrs).get("id")==self.key:self.in_source=True
    def handle_endtag(self,tag):
        if tag=="script":self.in_source=False
    def handle_data(self,data):
        if self.in_source:self.chunks.append(data)
def extract(data,key):
    p=Packet(key);p.feed(data.decode());return json.loads("".join(p.chunks))
def pack(label,filename,key,role,guide,extract_fn):
    html=filename.read_bytes()
    data=extract(html,key)
    extract_fn(data)
    directions=("AgentTreasury | "+label+"\n\n"+guide+"\n\n"
      "Open the enclosed HTML locally in a browser. No account, wallet, signature or payment is needed. "
      "Do not forward the form or your results to another participant. Use a study alias rather than your name. "
      "Return your exported JSON privately to the person coordinating the study.\n").encode()
    name=a.output/(label+".zip")
    with ZipFile(name,"x") as z:
        for key,raw in (("START-HERE.txt",directions),("review.html",html)):
            m=ZipInfo(key,(2026,12,3,0,0,0));m.compress_type=ZIP_DEFLATED;m.external_attr=0o100644<<16
            z.writestr(m,raw)
    with ZipFile(name) as z:
        assert z.testzip() is None and sorted(z.namelist())==["START-HERE.txt","review.html"]
        assert sha(z.read("review.html"))==sha(html)
    return {"name":name.name,"role":role,"sha256":sha(name.read_bytes()),"formSha256":sha(html),"bytes":name.stat().st_size}
def payment(v):
    cases=v["packet"]["cases"];assert len(cases)==12 and v["packet"]["reviewer"] is None
    assert all(c.get("review") is None for c in cases)
def fee(v):
    assert len(v["cases"])==12 and all(c["accepted"]==[] and c["reason"]=="" for c in v["cases"])
    assert not v.get("reviewer") and not v.get("independentlyReviewed")
def operator(v):
    assert len(v["cases"])==12 and all(not ({"arm","expected","method","correct","assignments"} & c.keys()) for c in v["cases"])
    assert "assignments" not in v and "traceSha256" not in v
forms=a.vault/"190-external-review"
kits=[pack("payment-independent-review",a.vault/"45-external-review-form.html","data","Independent payment reviewer",
    "Review each of the twelve payment incidents. Record defensible next actions, supporting observations, open questions and rationale. Declare model assistance and prior exposure accurately. Download a draft before closing the tab. Use a different reviewer or document possible conflicts of interest if you also helped develop the system.",payment),
    pack("fee-independent-review",forms/"independent-review.html","source","Independent contract reviewer",
    "For each dispute, choose one or more acceptable pairs of contract paragraph and original record, then give your reason. Do not consult prototype answers or operator forms. Declare prior exposure honestly; practice returns and incomplete drafts are ineligible for official label freezing.",fee)]
for cohort in ["A","B","C"]:
    kits.append(pack("fee-operator-"+cohort,forms/("cohort-"+cohort+".html"),"packet","One assigned operator",
      "The coordinator assigned this form to you. Work through each case once. Read the contract and decide which record you would request. Cite the paragraph supporting that choice. You can change a draft, skip or escalate a case. Export a session even if you stop early. Read the consent information on the first screen and choose the origin that describes your participation.",operator))
report={"preparedNotDistributed":True,"contains":kits,"participants":0,
        "instructionsForCoordinator":"Send each reviewer only their own independent packet and each participant only one assigned cohort. Keep this directory, the coordinator JSON and source traces away from participants. The inclusion of an archive here does not record consent, recruitment or attendance."}
a.manifest.write_text(json.dumps(report,indent=2)+"\n")
print("Five isolated archives verified. Nobody recruited, contacted or scored.")
