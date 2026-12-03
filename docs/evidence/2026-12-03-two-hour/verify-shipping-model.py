"""Serialize native release checks that require the same fixed loopback model port."""
import argparse
import datetime
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import urllib.request

p=argparse.ArgumentParser()
p.add_argument("--resume-browser",action="store_true")
for key in ("node","source","runtime","evidence","model","playwright","chrome","ollama"):
    p.add_argument("--"+key,required=True)
a=p.parse_args()
src=Path(a.source).resolve();ev=Path(a.evidence).resolve()
clock=lambda:datetime.datetime.now(datetime.timezone.utc).isoformat()
logfile=ev/"shipping-model-sequence.jsonl"
handle=logfile.open("a" if a.resume_browser else "x")
def event(name,**kwargs):
    handle.write(json.dumps(dict(utc=clock(),phase=name,**kwargs))+"\n");handle.flush()
def port_free():
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        try:s.bind(("127.0.0.1",11434));return True
        except OSError:return False
env={k:v for k,v in os.environ.items() if k in {"PATH","HOME","TMPDIR","LC_ALL","LANG","OLLAMA_MODELS"}}
env.update(OLLAMA_NO_CLOUD="1",OLLAMA_HOST="127.0.0.1:11434",GATEWAY_NETWORK="arcTestnet")
def run(key,args,timeout):
    event("start",run=key)
    with (ev/(key+".log")).open("x") as out:
        result=subprocess.run([a.node,*args,"--output",str(ev/key)],cwd=src,env=env,stdout=out,stderr=subprocess.STDOUT,timeout=timeout)
    event("end",run=key,code=result.returncode)
    result.check_returncode()

if a.resume_browser:
    previous=[json.loads(line) for line in logfile.read_text().splitlines()]
    assert [s["run"] for s in previous if s["phase"]=="end" and s["code"]==0]==["shipping-invalid-transport","shipping-three-process","shipping-real-model-outage"]
    assert not (ev/"shipping-browser-restore.log").exists()
    event("resuming-after-port-probe",previousError="AssertionError at the immediate non-reusable bind after the successful real-model outage test. Browser had not started.")
else:
    event("waiting-for-owned-endurance",release=a.runtime)
    deadline=time.monotonic()+2100
    while not (ev/"native-production-endurance/result.json").is_file() or not port_free():
        if time.monotonic()>=deadline:raise TimeoutError("The prior run did not release its port")
        time.sleep(2)
    event("owned-loopback-released")
    run("shipping-invalid-transport",["scripts/local-model-outage.mjs","--fixture"],55)
    run("shipping-three-process",["scripts/production-pilot-drill.mjs","--runtime",a.runtime,"--seconds","6","--interval-ms","350"],65)
    run("shipping-real-model-outage",["scripts/local-model-outage.mjs","--model",a.model],100)
deadline=time.monotonic()+65
while not port_free():
    if time.monotonic()>deadline:raise TimeoutError("Owned model port remains in use")
    time.sleep(.5)
worker=subprocess.Popen([a.ollama,"serve"],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for attempt in range(80):
        if worker.poll() is not None:raise RuntimeError("Owned local model exited before readiness")
        try:
            with urllib.request.urlopen("http://127.0.0.1:11434/api/version",timeout=.35) as resp:
                assert json.load(resp).get("version")
            break
        except OSError:time.sleep(.2)
    else:raise TimeoutError("Owned loopback model failed readiness")
    run("shipping-browser-restore",["scripts/pilot-invoice-trial.mjs","--model",a.model,"--cold-restore",
        "--playwright-module",a.playwright,"--browser-executable",a.chrome],115)
finally:
    if worker.poll() is None:worker.terminate()
    worker.wait(timeout=12)
event("complete",ownedPortReleased=port_free())
handle.close()
