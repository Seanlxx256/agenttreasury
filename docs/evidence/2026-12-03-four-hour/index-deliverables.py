import argparse,hashlib,json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument("--workspace",required=True,type=Path);p.add_argument("--output",required=True,type=Path);a=p.parse_args()
root=a.workspace.resolve();outputs=root/"outputs";rows=[]
def add(file,kind):
    assert file.is_file() and not file.is_symlink()
    rows.append({"path":str(file.relative_to(root)),"kind":kind,"bytes":file.stat().st_size,"sha256":hashlib.sha256(file.read_bytes()).hexdigest()})
add(outputs/"AgentTreasury-Four-Hour-Engineering-Report.docx","Chinese engineering report")
add(outputs/"AgentTreasury-Four-Hour-Report-Source"/"build_report.py","Word report generator; run from repository root with --final")
for name,label in [("AgentTreasury-Contract-Adapter-20261203","joint prediction experiment"),("AgentTreasury-Document-Adapter-20261203","factored document experiment")]:
    files=sorted((outputs/name).iterdir());assert {f.name for f in files}=={"adapter_config.json","adapters.safetensors","0000060_adapters.safetensors","0000120_adapters.safetensors","0000180_adapters.safetensors"}
    for file in files:add(file,label)
kits=sorted((outputs/"AgentTreasury-Independent-Review-Kits").glob("*.zip"));assert len(kits)==5
for file in kits:add(file,"one recipient only; prepared and not distributed")
for name in ["docs/enterprise-engineering-report-2026-12-03.md","docs/enterprise-agent-spending.md"]:
    add(root/"agenttreasury"/name,"English working documentation")
a.output.write_text(json.dumps({"workspacePathConvention":"Relative to the folder containing agenttreasury/ and outputs/","files":rows},indent=2)+"\n")
print("Companion documents, five recipient kits and both five-file adapter sets:",len(rows))
