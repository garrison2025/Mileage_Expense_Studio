"""Verify integrity and completeness of a design lock; not aesthetic certification."""
import argparse
import hashlib
import json
import re
from datetime import date
from pathlib import Path

REQUIRED = {"design", "prototype", "desktop", "mobile", "approval"}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp"}

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def validate(data, root):
    errors = []
    def require(ok, msg):
        if not ok:
            errors.append(msg)
    require(data.get("schema_version") == 1, "schema_version must be 1")
    require(data.get("status") == "APPROVED", "design not approved")
    for field in ("direction", "designer", "reviewer"):
        require(isinstance(data.get(field), str) and bool(data[field].strip()), field + " required")
    require(str(data.get("designer", "")).strip().casefold() != str(data.get("reviewer", "")).strip().casefold(), "separate reviewer required")
    try:
        date.fromisoformat(data.get("approved_date", ""))
    except (ValueError, TypeError):
        errors.append("valid approval date required")
    artifacts = data.get("artifacts", [])
    if not isinstance(artifacts, list):
        return errors + ["artifacts must be a list"]
    roles, paths, images = set(), set(), set()
    root = root.resolve()
    for a in artifacts:
        if not isinstance(a, dict):
            errors.append("invalid artifact")
            continue
        role, name, expected = a.get("role"), a.get("path"), a.get("sha256")
        if not isinstance(role, str) or not role.strip() or not isinstance(name, str) or not name.strip():
            errors.append("artifact role and path required")
            continue
        p = (root / name).resolve()
        if Path(name).is_absolute() or not p.is_relative_to(root) or not p.is_file():
            errors.append("missing or unsafe: " + name)
            continue
        require(p not in paths, "duplicate artifact path: " + name)
        paths.add(p)
        roles.add(role)
        require(p.stat().st_size > 0, "empty artifact: " + name)
        actual = digest(p)
        require(isinstance(expected, str) and bool(re.fullmatch("[0-9a-f]{64}", expected)) and actual == expected, "hash mismatch: " + name)
        if role in ("desktop", "mobile"):
            require(p.suffix.lower() in IMAGE_EXT, "expected screenshot: " + name)
            require(actual not in images, "duplicate screenshot bytes: " + name)
            images.add(actual)
    require(REQUIRED.issubset(roles), "missing required artifact roles: " + ", ".join(sorted(REQUIRED - roles)))
    return errors

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--hash", type=Path)
    p.add_argument("--manifest", type=Path)
    p.add_argument("--root", type=Path, default=Path("."))
    a = p.parse_args()
    if a.hash:
        print(digest(a.hash))
        return 0
    if not a.manifest:
        p.error("--manifest or --hash required")
    try:
        errors = validate(json.loads(a.manifest.read_text(encoding="utf8")), a.root)
    except (OSError, ValueError, TypeError, AttributeError) as exc:
        errors = [str(exc)]
    print(json.dumps({"status": "FAIL" if errors else "PASS", "meaning": "Design lock integrity only, not aesthetic approval certification", "errors": errors}, indent=2))
    return int(bool(errors))

if __name__ == "__main__":
    raise SystemExit(main())
