"""Check art-direction completeness, scoped color contrast and design-lock binding.
This is not proof of originality, rights, reviewer authenticity or aesthetic quality.
"""
import argparse
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlparse
from validate_design_lock import validate as validate_lock

def present(v):
    return isinstance(v, str) and bool(v.strip())

def color(v):
    if not isinstance(v, str) or not re.fullmatch(r"#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?", v):
        raise ValueError("Expected opaque #RGB or #RRGGBB")
    h = v[1:]
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]

def contrast(a, b):
    def luminance(v):
        c = [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in color(v)]
        return sum(x*w for x,w in zip(c, (.2126,.7152,.0722)))
    x, y = sorted((luminance(a), luminance(b)))
    return (y+.05)/(x+.05)

def safe_file(root, name):
    if not present(name) or Path(name).is_absolute():
        return None
    p = (root / name).resolve()
    return p if p.is_relative_to(root) and p.is_file() and p.stat().st_size > 0 else None

def validate(data, lock, root):
    root = root.resolve()
    errors = []
    def need(ok, message):
        if not ok:
            errors.append(message)
    if not isinstance(data, dict) or not isinstance(lock, dict):
        return ["brief and lock must be objects"]
    need(data.get("schema_version") == 1, "schema_version must be 1")
    need(data.get("status") == "APPROVED", "art direction not approved")
    for k in ("project", "task", "audience", "identity_thesis"):
        need(present(data.get(k)), k + " required")
    def group(name, keys):
        v = data.get(name, {})
        if not isinstance(v, dict):
            errors.append(name + " must be an object")
            return {}
        for k in keys:
            need(present(v.get(k)), name + "." + k + " required")
        return v
    graphic = group("signature_graphic", ("description", "purpose", "source_path", "author", "rights"))
    group("typography", ("display", "body", "data", "labels", "long_content_fixture"))
    colors = group("semantic_colors", ("page", "surface", "text", "muted", "action", "on_action", "border", "focus", "error"))
    try:
        for k in ("page","surface","text","muted","action","on_action","border","focus","error"):
            color(colors.get(k))
        for a,b in (("text","page"),("muted","page"),("text","surface"),("muted","surface"),("on_action","action"),("error","surface")):
            need(contrast(colors[a], colors[b]) >= 4.5, "contrast below 4.5:1: "+a+"/"+b)
        for b in ("page","surface"):
            need(contrast(colors["focus"],colors[b]) >= 3, "focus contrast below 3:1: "+b)
    except ValueError as exc:
        errors.append(str(exc))
    composition = group("composition", ("first_action","primary_result","secondary_controls"))
    order = composition.get("mobile_order")
    need(isinstance(order,list) and len(order)>=2 and all(present(x) for x in order), "mobile_order requires two or more named sections")
    motion = group("motion", ("trigger","purpose","reduced_motion","cancellation"))
    duration = motion.get("duration_ms")
    need(type(duration) is int and 0 <= duration <= 10000, "motion.duration_ms must be 0–10000; use 0 for no motion")
    comparisons = data.get("portfolio_comparisons")
    if not isinstance(comparisons,list) or any(not isinstance(x,dict) for x in comparisons):
        errors.append("portfolio_comparisons must be an array of records")
    else:
        projects = {x["project"].strip().casefold() for x in comparisons if present(x.get("project"))}
        need(len(projects) >= 2 and str(data.get("project","")).strip().casefold() not in projects, "two distinct other portfolio projects required")
        for x in comparisons:
            need(present(x.get("project")) and present(x.get("difference")), "comparison project and difference required")
    sources = data.get("source_evidence")
    if not isinstance(sources,list) or not sources:
        errors.append("at least one art-direction source record required; full research gate remains separate")
    else:
        for x in sources:
            if not isinstance(x,dict) or not all(present(x.get(k)) for k in ("url","observed","limitation")):
                errors.append("source url, observed and limitation required")
                continue
            u = urlparse(x["url"])
            need(u.scheme in ("http","https") and bool(u.netloc), "source URL must be http(s)")
    review = group("review", ("status","reviewer","date"))
    need(review.get("status") == "APPROVED", "art direction review not approved")
    need(review.get("reviewer") == lock.get("reviewer") and review.get("date") == lock.get("approved_date"), "brief review must match design-lock approval")
    try:
        date.fromisoformat(review.get("date",""))
    except (TypeError,ValueError):
        errors.append("review date invalid")
    artifacts = lock.get("artifacts",[])
    if not isinstance(artifacts,list):
        return errors + ["lock artifacts must be a list"]
    paths = {p for x in artifacts if isinstance(x,dict) if (p:=safe_file(root,x.get("path"))) is not None}
    graphic_path = safe_file(root,graphic.get("source_path"))
    need(graphic_path is not None and graphic_path in paths, "signature graphic must exist inside project and be included in lock")
    ev = review.get("evidence")
    need(isinstance(ev,list) and bool(ev) and all(safe_file(root,x) in paths and safe_file(root,x) is not None for x in ev), "review evidence files must be included in design lock")
    errors.extend(validate_lock(lock, root))
    return errors

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lock",type=Path,required=True)
    parser.add_argument("--root",type=Path,default=Path("."))
    a=parser.parse_args()
    try:
        root=a.root.resolve()
        lock=json.loads(a.lock.read_text(encoding="utf8"))
        entries=[x for x in lock.get("artifacts",[]) if isinstance(x,dict) and x.get("role")=="art-direction"]
        if len(entries)!=1:
            raise ValueError("exactly one art-direction artifact required in design lock")
        brief=safe_file(root,entries[0].get("path"))
        if brief is None:
            raise ValueError("missing or unsafe art-direction brief")
        errors=validate(json.loads(brief.read_text(encoding="utf8")),lock,root)
    except (OSError,ValueError,TypeError,AttributeError,KeyError) as exc:
        errors=[str(exc)]
    print(json.dumps({"status":"FAIL" if errors else "PASS","meaning":"Structural completeness, scoped contrast and lock integrity only","errors":errors},indent=2))
    return int(bool(errors))

if __name__=="__main__":
    raise SystemExit(main())
