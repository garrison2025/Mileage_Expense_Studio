"""Bind recompiled CI reports to checkout identity; not a signature or aesthetic approval."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path
try:
    from .compile_release_report import compile_report
except ImportError:
    from compile_release_report import compile_report

CORE={"seo":("seo","seo.json"),"geo":("geo","geo.json"),"browser":("playwright","playwright-report.json")}
def seal(root,commit,run_id,manifest):
    if not re.fullmatch(r"[0-9a-f]{40}",commit) or not run_id: raise ValueError("checkout SHA and run identity required")
    root=root.resolve()
    raw_manifest=manifest.read_bytes()
    spec=json.loads(raw_manifest)
    checks=spec.get("checks",[])
    if not isinstance(checks,list) or not checks: raise ValueError("empty release manifest")
    by_id={x["id"]:x for x in checks}
    if len(by_id)!=len(checks): raise ValueError("duplicate check ID")
    for key,(kind,name) in CORE.items():
        row=by_id.get(key,{})
        if (row.get("type"),row.get("file"),row.get("required"))!=(kind,name,True): raise ValueError("missing or incorrect core check: "+key)
    names=set()
    for row in checks:
        name=row.get("file")
        if not isinstance(name,str) or not name or Path(name).is_absolute() or ".." in Path(name).parts: raise ValueError("unsafe evidence path")
        p=root/name
        if not p.resolve().is_relative_to(root) or p.is_symlink() or any(q.is_symlink() for q in p.parents if q!=root and q.is_relative_to(root)): raise ValueError("unsafe evidence path: "+name)
        if name in {"release-summary.json","ci-provenance.json"} or name in names: raise ValueError("reused or reserved report: "+name)
        names.add(name)
    summary_path=root/"release-summary.json"
    if summary_path.is_symlink(): raise ValueError("unsafe release summary")
    summary=json.loads(summary_path.read_text(encoding="utf8"))
    fresh=compile_report(spec,root)
    if fresh!=summary or fresh.get("status")!="PASS": raise ValueError("release summary differs from independently recompiled passing evidence")
    if any(x["required"] and x["status"] not in {"PASS","NOT_APPLICABLE"} for x in fresh["checks"]): raise ValueError("required evidence incomplete")
    # Include optional existing reports so later modifications cannot be hidden.
    hashes={}
    for name in sorted(names|{"release-summary.json"}):
        p=root/name
        if p.is_file(): hashes[name]=hashlib.sha256(p.read_bytes()).hexdigest()
    return {"schema_version":2,"commit":commit,"run_id":run_id,"manifest_sha256":hashlib.sha256(raw_manifest).hexdigest(),"reports":hashes,"status":"CI_REPORTS_BOUND","limitations":"Recompiled report consistency and hashes only. Not a signature, independent review, deployment or aesthetic approval"}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--evidence-dir",type=Path,default=Path("release-evidence"));p.add_argument("--manifest",type=Path,required=True);p.add_argument("--expected-sha",required=True);p.add_argument("--run-id",required=True);a=p.parse_args()
    try:
        actual=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
        if actual!=a.expected_sha: raise ValueError("checkout SHA mismatch")
        report=seal(a.evidence_dir,actual,a.run_id,a.manifest)
        target=a.evidence_dir/"ci-provenance.json"
        if target.is_symlink(): raise ValueError("unsafe provenance path")
        target.write_text(json.dumps(report,indent=2)+"\n",encoding="utf8")
    except (OSError,ValueError,KeyError,TypeError,AttributeError,subprocess.CalledProcessError) as e: p.exit(1,str(e)+"\n")
if __name__=="__main__": main()
