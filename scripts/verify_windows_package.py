"""Verify completeness and checksums of a fresh, trusted TGOL package (not a signature)."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re

REQUIRED = {
    "the game of life.exe", "dist/index.html", "Microsoft.Web.WebView2.Core.dll",
    "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll", "WebView2-LICENSE.txt",
    "WebView2-NOTICE.txt", "Lucide-LICENSE.txt", "Upstream-LICENSE.txt",
}


def verify_package(source, flavor=None):
    source = Path(source)
    if is_link(source):
        raise ValueError("Package directory cannot be a link")
    source = source.resolve(strict=True)
    manifest_file = source / "manifest.json"
    if is_link(manifest_file) or not manifest_file.is_file():
        raise ValueError("Missing or linked manifest.json")
    manifest = json.loads(manifest_file.read_text(encoding="utf-8-sig"))
    if (
        manifest.get("schemaVersion") != 1
        or manifest.get("platform") != "windows-x64"
        or manifest.get("flavor") not in ("personal-only", "personal-with-optional-shared-projects")
        or (flavor is not None and manifest.get("flavor") != flavor)
        or not re.fullmatch(r"[0-9A-Fa-f]{64}", manifest.get("webSource", {}).get("sha256", ""))
    ):
        raise ValueError("Unexpected manifest schema, platform, flavor or source identity")
    expected = {}
    names = set()
    for row in manifest["files"]:
        name = row["path"]
        parts = name.split("/")
        if any(
            not part or part in (".", "..") or part.endswith((" ", "."))
            or any(c in part for c in '\\:<>"|?*') or any(ord(c) < 32 for c in part)
            for part in parts
        ) or name.casefold() == "manifest.json" or name.casefold() in names:
            raise ValueError(f"Invalid or duplicate manifest filename: {name!r}")
        names.add(name.casefold())
        expected[name] = row
    if not REQUIRED <= expected.keys():
        raise ValueError(f"Missing required manifest entries: {sorted(REQUIRED - expected.keys())}")

    actual = {}
    for root, directories, files in os.walk(source, onerror=raise_walk_error):
        for name in directories + files:
            path = Path(root) / name
            if is_link(path):
                raise ValueError(f"Package cannot contain links or junctions: {path.name}")
        for name in files:
            path = Path(root) / name
            rel = path.relative_to(source).as_posix()
            if rel != "manifest.json":
                if not path.is_file():
                    raise ValueError(f"Not a regular package file: {rel}")
                actual[rel] = path
    if actual.keys() != expected.keys():
        raise ValueError(f"Package contents differ from manifest: missing {sorted(expected.keys() - actual.keys())}, extra {sorted(actual.keys() - expected.keys())}")
    for name, row in expected.items():
        with actual[name].open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual[name].stat().st_size != row["bytes"] or digest.lower() != row["sha256"].lower():
            raise ValueError(f"Size or SHA-256 mismatch: {name}")

    html = actual["dist/index.html"].read_text(encoding="utf-8")
    entry = re.findall(r'\b(?:src|href)="(/assets/[^"]+)"', html)
    if not any(path.endswith(".js") for path in entry) or not any(path.endswith(".css") for path in entry):
        raise ValueError("Missing generated JavaScript or CSS entry in dist/index.html")
    for path in entry:
        if "dist" + path not in expected:
            raise ValueError(f"Web entry points at an unlisted asset: {path}")
    return len(actual)


def is_link(path):
    return path.is_symlink() or path.is_junction()


def raise_walk_error(error):
    raise error


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--flavor", choices=("personal-only", "personal-with-optional-shared-projects"))
    args = parser.parse_args()
    count = verify_package(args.package, args.flavor)
    print(f"PASS complete Windows package: {count} verified files, manifest flavor and web entry assets.", flush=True)
