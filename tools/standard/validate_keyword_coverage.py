#!/usr/bin/env python3
"""Reconcile the original approved keyword inventory against reviewed built routes."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROUTE = re.compile(r"/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]*")
SHA = re.compile(r"[0-9a-f]{64}")

def filled(v):
    return isinstance(v, str) and bool(v.strip()) and "REPLACE_ME" not in v

def rows(doc, name):
    if not isinstance(doc, dict) or doc.get("version") != 1:
        raise ValueError(name + ": version 1 object required")
    data = doc.get("rows")
    if not isinstance(data, list) or not data:
        raise ValueError(name + ": nonempty rows required")
    out = {}
    for row in data:
        if not isinstance(row, dict) or not filled(row.get("id")) or row["id"] in out:
            raise ValueError(name + ": missing or duplicate ID")
        out[row["id"]] = row
    return out

def built_route(root, route):
    if not isinstance(route, str) or not ROUTE.fullmatch(route):
        return False
    parts = route.strip("/").split("/") if route != "/" else []
    if any(p in {"", ".", ".."} for p in parts):
        return False
    base = root.joinpath(*parts)
    candidates = [base / "index.html"]
    if parts and not route.endswith("/"):
        candidates += [base if base.suffix == ".html" else base.with_suffix(base.suffix + ".html")]
    return any(p.is_file() and p.resolve().is_relative_to(root) for p in candidates)

def reconcile(approved_raw, mapping, site_dir, expected_hash):
    root = Path(site_dir).resolve()
    digest = hashlib.sha256(approved_raw).hexdigest()
    if not SHA.fullmatch(expected_hash or "") or digest != expected_hash:
        raise ValueError("approved source hash mismatch; do not regenerate the denominator from implementation")
    approved = json.loads(approved_raw)
    original = rows(approved, "approved source")
    if not filled(approved.get("source_ref")):
        raise ValueError("immutable source reference required")
    mapped = rows(mapping, "coverage map")
    errors = []
    output = []
    intents = {}
    exact = set()
    for key, item in original.items():
        if not all(filled(item.get(k)) for k in ("keyword", "market", "language", "intent")):
            raise ValueError("incomplete approved source row: " + key)
        identity = (item["market"].strip().casefold(), item["language"].strip().casefold(), item["keyword"].strip().casefold())
        if identity in exact:
            raise ValueError("duplicate approved keyword/market/language: " + key)
        exact.add(identity)
        row = mapped.get(key, {})
        route = row.get("route")
        problems = []
        if not row:
            problems.append("MISSING_MAPPING")
        else:
            if row.get("status") != "VERIFIED" or not filled(row.get("evidence")):
                problems.append("UNVERIFIED_INTENT_OR_MISSING_EVIDENCE")
            if not built_route(root, route):
                problems.append("BUILT_ROUTE_MISSING_OR_INVALID")
        if not problems:
            intent = (identity[0], identity[1], item["intent"].strip().casefold())
            intents.setdefault(intent, set()).add(route.rstrip("/") or "/")
        output.append({"id": key, "keyword": item["keyword"], "route": route,
                       "status": "UNVERIFIED" if problems else "MAPPED",
                       "problems": problems})
        errors.extend(key + ": " + p for p in problems)
    for key in sorted(set(mapped) - set(original)):
        errors.append(key + ": NOT_IN_APPROVED_SOURCE")
    for intent, routes in sorted(intents.items()):
        if len(routes) > 1:
            errors.append("INTENT_SPLIT: " + str(intent) + " -> " + ", ".join(sorted(routes)))
    return {"version": 1, "kind": "keyword-coverage", "status": "FAIL" if errors else "PASS",
            "source_ref": approved["source_ref"], "source_sha256": digest,
            "approved_count": len(original), "mapped_count": sum(r["status"] == "MAPPED" for r in output),
            "errors": errors, "rows": output,
            "scope": "Source reconciliation, built route presence and recorded intent evidence only; not proof of semantic quality, independent review, indexing or rankings."}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--approved", required=True, type=Path)
    p.add_argument("--approved-sha256", required=True)
    p.add_argument("--mapping", required=True, type=Path)
    p.add_argument("--site-dir", required=True, type=Path)
    p.add_argument("--output", type=Path)
    a = p.parse_args()
    try:
        result = reconcile(a.approved.read_bytes(), json.loads(a.mapping.read_text(encoding="utf8")), a.site_dir, a.approved_sha256)
    except (ValueError, OSError, TypeError) as e:
        result = {"version": 1, "kind": "keyword-coverage", "status": "FAIL", "errors": [str(e)]}
    raw = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if a.output:
        a.output.parent.mkdir(parents=True, exist_ok=True)
        a.output.write_text(raw, encoding="utf8")
    print(raw, end="")
    return int(result["status"] != "PASS")

if __name__ == "__main__":
    raise SystemExit(main())
