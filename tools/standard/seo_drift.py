#!/usr/bin/env python3
"""Compare existing same-scope SEO reports offline. Advisory; no fetch or baseline writes."""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

def index(report):
    kind = report.get("kind")
    if kind == "seo-static":
        origin = report.get("base_url")
    elif kind == "seo-live":
        origin = report.get("production")
    else:
        raise ValueError("Report needs explicit seo-static or seo-live kind; rerun the existing audit")
    if not isinstance(origin, str):
        raise ValueError("Missing report origin")
    p = urlsplit(origin)
    if p.scheme not in ("https", "http") or not p.hostname or p.username or p.password or p.path not in ("", "/") or p.query or p.fragment:
        raise ValueError("Invalid report origin")
    pages = report.get("pages")
    if not isinstance(pages, list):
        raise ValueError("Missing page observations")
    result = {}
    for page in pages:
        route = page.get("route") if isinstance(page, dict) else None
        if not isinstance(route, str) or not route.startswith("/") or route.startswith("//") or route in result:
            raise ValueError("Invalid or duplicate route")
        result[route] = page
    return (kind, origin.rstrip("/")), result

def noindex(page):
    vals = page.get("robots_meta")
    if not isinstance(vals, list) or not all(isinstance(v, str) for v in vals):
        return None
    return any(re.search(r"(?<![\w-])noindex(?![\w-])", v, re.I) for v in vals)

def alternates(value):
    if not isinstance(value, list):
        return None
    return sorted((v["code"].lower(), v["href"]) for v in value)

def compare(baseline, current):
    key, old = index(baseline)
    other, new = index(current)
    if key != other:
        raise ValueError("Different origins or evidence scopes; do not compare")
    kind, origin = key
    if not old:
        raise ValueError("Empty baseline")
    if kind == "seo-static" and baseline.get("summary", {}).get("error") != 0:
        raise ValueError("Baseline contains static audit errors")
    if kind == "seo-live" and baseline.get("status") != "PASS":
        raise ValueError("Live baseline must come from a passing probe")
    findings = []
    unknown = []
    def add(route, code, severity, before, after):
        findings.append(dict(route=route, code=code, severity=severity, before=before, after=after))
    for route in sorted(old.keys() - new.keys()):
        unknown.append({"route": route, "reason": "NOT_OBSERVED_IN_CURRENT_SCOPE"})
    for route in sorted(new.keys() - old.keys()):
        add(route, "NEW_OBSERVED_ROUTE", "info", None, route)
    for route in sorted(old.keys() & new.keys()):
        x, y = old[route], new[route]
        if kind == "seo-live":
            before, after = x.get("http_status"), y.get("http_status")
            if before == 200 and after in (404, 410):
                add(route, "HTTP_GONE", "high", before, after)
            elif before == 200 and isinstance(after, int) and after >= 400:
                add(route, "HTTP_UNAVAILABLE", "warning", before, after)
            if before != 200 or after != 200:
                unknown.append({"route": route, "reason": "NON_200_METADATA_NOT_COMPARABLE"})
                continue
            if x.get("final_url") and y.get("final_url") and x["final_url"] != y["final_url"]:
                add(route, "FINAL_URL_CHANGED", "warning", x["final_url"], y["final_url"])
        before, after = noindex(x), noindex(y)
        if before is None or after is None:
            unknown.append({"route": route, "reason": "ROBOTS_NOT_COMPARABLE"})
        elif not before and after:
            add(route, "NOINDEX_ADDED", "high", False, True)
        if "canonical" in x and "canonical" in y and x["canonical"] != y["canonical"]:
            add(route, "CANONICAL_CHANGED", "high" if x["canonical"] == [origin + route] else "warning", x["canonical"], y["canonical"])
        for field, code in (("title", "TITLE_CHANGED"), ("h1", "H1_CHANGED"), ("description", "DESCRIPTION_CHANGED"), ("html_lang", "LANG_CHANGED")):
            if field in x and field in y and x[field] != y[field]:
                add(route, code, "warning" if x[field] and not y[field] else "info", x[field], y[field])
        if "hreflang" in x and "hreflang" in y and alternates(x["hreflang"]) != alternates(y["hreflang"]):
            add(route, "HREFLANG_CHANGED", "warning", x["hreflang"], y["hreflang"])
        if x.get("sitemap_listed") is True and y.get("sitemap_listed") is False:
            add(route, "SITEMAP_MEMBERSHIP_LOST", "warning", True, False)
        if x.get("schema_count", 0) and y.get("schema_count") == 0:
            add(route, "SCHEMA_REMOVED", "warning", x["schema_count"], 0)
        elif x.get("schema_sha256") and y.get("schema_sha256") and x["schema_sha256"] != y["schema_sha256"]:
            add(route, "SCHEMA_CHANGED", "info", x["schema_sha256"], y["schema_sha256"])
        if isinstance(x.get("in_site_links"), int) and isinstance(y.get("in_site_links"), int) and x["in_site_links"] > 0 and y["in_site_links"] == 0:
            add(route, "INTERNAL_LINKS_ZERO", "warning", x["in_site_links"], 0)
    return {"kind": "seo-drift", "version": 1, "origin": origin, "source_kind": kind,
            "scope": "advisory differences in observed routes only; no indexation, ranking or crawler claim",
            "baseline_routes": len(old), "current_routes": len(new), "compared_routes": len(old.keys() & new.keys()),
            "status": "PARTIAL" if unknown or (kind == "seo-live" and current.get("status") != "PASS") or (kind == "seo-static" and current.get("summary", {}).get("error") != 0) else "COMPARED",
            "findings": findings, "unknown": unknown}

def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline", required=True, type=Path)
    p.add_argument("--current", required=True, type=Path)
    p.add_argument("--output", required=True, type=Path)
    args = p.parse_args(argv)
    if args.output.resolve() in (args.baseline.resolve(), args.current.resolve()):
        p.error("Output must not overwrite either evidence input")
    try:
        report = compare(json.loads(args.baseline.read_text(encoding="utf8")), json.loads(args.current.read_text(encoding="utf8")))
    except (ValueError, TypeError, KeyError, OSError) as e:
        p.error(str(e))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
