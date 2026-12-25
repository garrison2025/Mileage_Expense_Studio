#!/usr/bin/env python3
"""Read-only live HTTP release checks. Not a Google/Bing/AI crawler simulation."""
import argparse
import json
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse, urljoin


class Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = []
        self.robots = []
        self.title = []
        self.in_title = False
        self.lang = ""
        self.hreflang = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "html":
            self.lang = props.get("lang") or ""
        if tag == "a" and props.get("href"):
            self.links.append(props["href"])
        if tag == "link" and "alternate" in (props.get("rel") or "").lower().split() and props.get("hreflang") and props.get("href"):
            self.hreflang.append({"code": props["hreflang"], "href": props["href"]})
        if tag == "title":
            self.in_title = True
        if tag == "link" and "canonical" in (props.get("rel") or "").lower().split():
            self.canonical.append(props.get("href") or "")
        if tag == "meta" and (props.get("name") or "").lower() in {"robots", "googlebot"}:
            self.robots.append(props.get("content") or "")

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)


# Provider purpose labels are documentation-based, not crawler authentication.
BOT_PURPOSES = (
    ("Googlebot", "search"),
    ("Google-Extended", "non_search_training_and_grounding_control"),
    ("OAI-SearchBot", "ai_search"),
    ("GPTBot", "training"),
    ("ChatGPT-User", "user_requested"),
    ("Claude-SearchBot", "ai_search"),
    ("ClaudeBot", "training"),
    ("Claude-User", "user_requested"),
)

def crawler_declarations(text):
    """Report named/wildcard declarations, not effective path authorization."""
    groups = []
    agents, rules = [], []
    for line in text.splitlines():
        line = line.split("#",1)[0].strip()
        if ":" not in line:
            continue
        key, value = (x.strip() for x in line.split(":",1))
        key = key.lower()
        if key == "user-agent" and value:
            if rules:
                groups.append((agents,rules))
                agents,rules=[],[]
            agents.append(value.casefold())
        elif key in ("allow","disallow") and agents:
            rules.append({"directive":key,"path":value})
    if agents:
        groups.append((agents,rules))
    result=[]
    for token,purpose in BOT_PURPOSES:
        direct=[rule for names,group in groups if token.casefold() in names for rule in group]
        wildcard=[rule for names,group in groups if "*" in names for rule in group]
        explicit=any(token.casefold() in names for names,_ in groups)
        result.append({"token":token,"purpose":purpose,"explicit_group":explicit,
                       "named_rules":direct,"wildcard_rules":wildcard})
    return {"status":"OBSERVED_DECLARATIONS","bots":result,
            "scope":"Named and wildcard robots.txt declarations only; not effective path matching, WAF access, bot identity, indexing, citation or Google Search generative AI controls"}


def same_origin(url, base):
    try:
        p, b = urlparse(url), urlparse(base)
        return (p.scheme == b.scheme == "https" and p.hostname == b.hostname
                and (p.port or 443) == (b.port or 443)
                and p.username is None and p.password is None and not p.fragment)
    except ValueError:
        return False


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 4
    max_repeats = 2

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not same_origin(newurl, req.full_url):
            raise urllib.error.HTTPError(req.full_url, code, "Cross-origin redirect not followed", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def sitemap_coverage(base, root_response, get, required, max_children=8):
    """Bounded same-origin XML traversal; incomplete evidence is never absence."""
    listed, visited, issues = set(), {base + "/sitemap.xml"}, []
    queue = [(base + "/sitemap.xml", root_response)]
    children = 0
    while queue:
        url, response = queue.pop(0)
        if response is None:
            issues.append("unavailable: " + url)
            continue
        if response["status"] != 200 or not same_origin(response["url"], base) or len(response["body"]) > 2097152:
            issues.append("unusable: " + url)
            continue
        body = response["body"]
        if b"<!doctype" in body.lower() or b"<!entity" in body.lower():
            issues.append("unsupported XML declaration: " + url)
            continue
        try:
            doc = ET.fromstring(body)
        except ET.ParseError:
            issues.append("invalid XML: " + url)
            continue
        name = doc.tag.rsplit("}", 1)[-1]
        if name not in {"urlset", "sitemapindex"}:
            issues.append("unexpected root: " + url)
            continue
        for entry in doc:
            if entry.tag.rsplit("}", 1)[-1] != ("url" if name == "urlset" else "sitemap"):
                continue
            locs = [e.text.strip() for e in entry if e.tag.rsplit("}", 1)[-1] == "loc" and e.text and e.text.strip()]
            if len(locs) != 1:
                issues.append("missing or ambiguous loc: " + url)
                continue
            loc = locs[0]
            if name == "urlset":
                listed.add(loc)
                continue
            if not same_origin(loc, base) or not urlparse(loc).path.startswith("/") or urlparse(loc).path.startswith("//"):
                issues.append("out-of-scope child sitemap")
                continue
            if loc in visited:
                issues.append("repeated child sitemap: " + loc)
                continue
            if children >= max_children:
                issues.append("child sitemap budget exhausted")
                break
            visited.add(loc)
            children += 1
            target = urlparse(loc)
            path = target.path + ("?" + target.query if target.query else "")
            queue.append((loc, get(path)))
    missing = sorted(set(required) - listed)
    return {"listed": listed, "missing": missing, "issues": issues, "children_requested": children,
            "status": "NOT_RUN" if issues else ("FAIL" if missing else "PASS")}


def fetch(url, timeout=15):
    """GET bytes (limited to 2 MiB). An HTTP error is evidence, not an exception."""
    req = urllib.request.Request(url, headers={
        "User-Agent": "WebsiteStarterStandard-ReleaseProbe/1.0 (read-only QA)",
        "Accept": "text/html, application/xml, application/json, */*",
    })
    try:
        with urllib.request.build_opener(SameOriginRedirect()).open(req, timeout=timeout) as resp:
            return {"status": resp.status, "url": resp.geturl(),
                    "headers": dict(resp.headers.items()), "body": resp.read(2097153)}
    except urllib.error.HTTPError as exc:
        with exc:
            return {"status": exc.code, "url": exc.geturl(),
                    "headers": dict(exc.headers.items()), "body": exc.read(2097153)}


def inspect(base, routes=(), preview_url=None, expected_sha=None,
            version_path="/build-info.json", timeout=15):
    base = base.rstrip("/")
    problems = []
    checks = []
    pages = {}
    cache = {}
    sitemap_result = None
    crawler_policy = {"status":"NOT_RUN","reason":"robots.txt not observed as usable text"}

    def check(name, status, detail):
        checks.append({"name": name, "status": status, "detail": detail})
        if status == "FAIL":
            problems.append(name + ": " + detail)

    def get(path, origin=base):
        target = origin.rstrip("/") + path
        if not same_origin(target, origin):
            check("scope:" + path, "FAIL", "Invalid probe URL")
            return None
        try:
            if target not in cache:
                cache[target] = fetch(target, timeout)
            result = cache[target]
            host = urlparse(result["url"]).netloc
            if host != urlparse(origin).netloc:
                check("host:" + path, "FAIL", "Unexpected final host " + host)
            if len(result["body"]) > 2097152:
                check("body-size:" + path, "FAIL", "Response exceeds 2 MiB inspection limit")
            return result
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            check("network:" + path, "FAIL", f"{type(exc).__name__}: {exc}")
            return None

    def observe(path, result):
        # A response that cannot be inspected is not evidence of missing metadata.
        page = {"route": path, "http_status": result["status"], "final_url": result["url"]}
        headers = {str(k).lower(): str(v) for k, v in result["headers"].items()}
        content_type = headers.get("content-type", "").lower()
        if result["status"] == 200 and len(result["body"]) <= 2097152 and (not content_type or "html" in content_type):
            parser = Head()
            parser.feed(result["body"].decode("utf8", errors="replace"))
            page.update(title=" ".join("".join(parser.title).split()), canonical=parser.canonical,
                        robots_meta=parser.robots + [headers.get("x-robots-tag", "")],
                        html_lang=parser.lang, hreflang=parser.hreflang,
                        html_links=sorted(set(parser.links)))
        pages[path] = page

    main = get("/")
    if main:
        observe("/", main)
        check("homepage", "PASS" if main["status"] == 200 else "FAIL",
              f"HTTP {main['status']}")
        head = Head()
        head.feed(main["body"].decode("utf8", errors="replace"))
        check("home-canonical", "PASS" if head.canonical == [base + "/"] else "FAIL",
              f"canonical={head.canonical}; expected={base + '/'}")
        response_headers = {str(k).lower(): str(v).lower() for k, v in main["headers"].items()}
        robots = ",".join(head.robots).lower() + "," + response_headers.get("x-robots-tag", "")
        check("production-indexable", "FAIL" if "noindex" in robots else "PASS",
              f"homepage robots directives: {robots}")
        check("home-title", "PASS" if "".join(head.title).strip() else "FAIL",
              "Homepage must serve title in raw HTML")

    required_sitemap_paths = {"/", *routes}
    for path in dict.fromkeys(["/robots.txt", "/sitemap.xml", *routes]):
        res = get(path)
        if res:
            check("route:" + path, "PASS" if res["status"] == 200 else "FAIL",
                  f"HTTP {res['status']}")
            if path in routes and path not in {"/robots.txt", "/sitemap.xml"}:
                observe(path, res)
            if path in routes and res["status"] == 200:
                page = Head()
                page.feed(res["body"].decode("utf8", errors="replace"))
                expect_url = base + path
                check("canonical:" + path, "PASS" if page.canonical == [expect_url] else "FAIL",
                      f"canonical={page.canonical}, expected={expect_url}")
                headers = {str(k).lower(): str(v).lower() for k, v in res["headers"].items()}
                directives = ",".join(page.robots).lower() + "," + headers.get("x-robots-tag", "")
                check("indexable:" + path, "FAIL" if "noindex" in directives else "PASS",
                      f"robots directives={directives}")
            if path == "/robots.txt" and res["status"] == 200:
                content = res["body"].decode("utf8", errors="replace")
                robot_headers = {str(k).lower(): str(v).lower() for k,v in res["headers"].items()}
                if len(res["body"]) <= 2097152 and same_origin(res["url"], base) and ("content-type" not in robot_headers or robot_headers["content-type"].startswith("text/plain")) and "<html" not in content.lower() and "<!doctype" not in content.lower():
                    crawler_policy = crawler_declarations(content)
                groups = []
                current_agents = []
                current_rules = []
                for line in content.splitlines():
                    line = line.split("#", 1)[0].strip()
                    if not line or ":" not in line:
                        if current_agents or current_rules:
                            groups.append((current_agents, current_rules))
                        current_agents, current_rules = [], []
                        continue
                    key, value = (part.strip().lower() for part in line.split(":", 1))
                    if key == "user-agent":
                        if current_rules:
                            groups.append((current_agents, current_rules))
                            current_agents, current_rules = [], []
                        current_agents.append(value)
                    elif key == "disallow":
                        current_rules.append(value)
                if current_agents or current_rules:
                    groups.append((current_agents, current_rules))
                sitewide_block = any("*" in agents and "/" in rules for agents, rules in groups)
                check("robots-global-indexing", "FAIL" if sitewide_block else "PASS",
                      "Sitewide User-agent:* Disallow:/ found" if sitewide_block
                      else "No obvious blanket Disallow:/ on default user agent")
            if path == "/sitemap.xml" and res["status"] == 200:
                try:
                    if len(res["body"]) > 2097152 or b"<!doctype" in res["body"].lower() or b"<!entity" in res["body"].lower():
                        raise ET.ParseError("Unsupported or oversized sitemap XML")
                    doc = ET.fromstring(res["body"])
                    tag = doc.tag.rsplit("}", 1)[-1]
                    check("sitemap-xml", "PASS" if tag in {"urlset", "sitemapindex"} else "FAIL",
                          f"XML root={tag}")
                    if tag in {"urlset", "sitemapindex"}:
                        sitemap_result = sitemap_coverage(base, res, get, {base + route for route in required_sitemap_paths})
                        check("sitemap-coverage", sitemap_result["status"],
                              f"Missing from observed sitemaps: {sitemap_result['missing']}; coverage limits: {sitemap_result['issues']}")
                except ET.ParseError as exc:
                    check("sitemap-xml", "FAIL", str(exc))

    if sitemap_result is not None:
        for route, page in pages.items():
            page["sitemap_listed"] = True if base + route in sitemap_result["listed"] else (None if sitemap_result["issues"] else False)
    # Advisory raw HTML locale observations only; links may require rendering.
    for route, page in pages.items():
        if "hreflang" not in page:
            continue
        for alt in page["hreflang"]:
            target = urljoin(base + route, alt["href"])
            if not same_origin(target, base):
                continue
            parsed = urlparse(target)
            target_route = parsed.path + ("?" + parsed.query if parsed.query else "")
            if target_route == route:
                continue
            if target_route not in pages or "hreflang" not in pages[target_route]:
                continue
            if not any(urljoin(base + target_route, back["href"]) == base + route for back in pages[target_route]["hreflang"]):
                check("locale-return:" + route, "ADVISORY", "No raw HTML return link observed on " + target_route)
    not_found = get("/__website-standard-release-probe-missing-404__")
    if not_found:
        check("real-404", "PASS" if not_found["status"] == 404 else "FAIL",
              f"expected HTTP 404, found {not_found['status']}")

    if preview_url:
        preview = get("/", origin=preview_url.rstrip("/"))
        if preview:
            check("preview-home", "PASS" if preview["status"] == 200 else "FAIL",
                  f"HTTP {preview['status']}")
            head = Head()
            head.feed(preview["body"].decode("utf8", errors="replace"))
            headers = {str(k).lower(): str(v).lower() for k, v in preview["headers"].items()}
            directives = ",".join(head.robots).lower() + "," + headers.get("x-robots-tag", "")
            check("preview-noindex", "PASS" if "noindex" in directives else "FAIL",
                  "Preview must supply noindex via raw HTML or X-Robots-Tag")
    else:
        check("preview-noindex", "NOT_APPLICABLE", "No preview URL supplied; record manually if one exists")

    if expected_sha:
        result = get(version_path)
        if result:
            if result["status"] != 200:
                check("deployed-commit", "FAIL", f"version endpoint HTTP {result['status']}")
            else:
                try:
                    info = json.loads(result["body"].decode("utf8"))
                    actual = info.get("commit")
                    check("deployed-commit",
                          "PASS" if actual == expected_sha else "FAIL",
                          f"deployed commit={actual!r}, required={expected_sha!r}")
                except (ValueError, UnicodeError, AttributeError) as exc:
                    check("deployed-commit", "FAIL", f"unreadable version JSON: {exc}")
    else:
        check("deployed-commit", "NOT_RUN",
              "Pass --expected-sha and publish /build-info.json with a commit field")

    status = "FAIL" if problems else ("PARTIAL" if any(x["status"] == "NOT_RUN" for x in checks) else "PASS")
    return {"scope": "live HTTP only; not Cloudflare account/WAF/verified bot/GSC or AI citations",
            "kind": "seo-live", "production": base, "preview": preview_url, "status": status,
            "pages": [pages[k] for k in sorted(pages)], "crawler_policy": crawler_policy, "checks": checks, "errors": problems}


def origin(value):
    parsed = urlparse(value)
    if not same_origin(value, value) or not parsed.hostname or parsed.path not in ("", "/") or parsed.query:
        raise argparse.ArgumentTypeError("Production/preview URL must be an HTTPS origin without path")
    return value.rstrip("/")


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--url", type=origin, required=True)
    cli.add_argument("--route", action="append", default=[])
    cli.add_argument("--preview-url", type=origin)
    cli.add_argument("--expected-sha")
    cli.add_argument("--version-path", default="/build-info.json")
    cli.add_argument("--timeout", type=int, default=15)
    cli.add_argument("--output", type=Path)
    args = cli.parse_args(argv)
    if any(not r.startswith("/") or r.startswith("//") for r in args.route):
        cli.error("--route values must be same-site absolute URL paths")
    if not args.version_path.startswith("/") or args.version_path.startswith("//"):
        cli.error("--version-path must be a same-site URL path")
    if args.timeout < 1 or args.timeout > 60:
        cli.error("--timeout must be 1..60 seconds")
    report = inspect(args.url, args.route, args.preview_url,
                     args.expected_sha, args.version_path, args.timeout)
    payload = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(payload, encoding="utf8")
    else:
        print(payload, end="")
    print(f"Production HTTP release gate: {report['status']}", file=sys.stderr)
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
