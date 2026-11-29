#!/usr/bin/env python
"""Inline the modular web simulator into one standalone HTML file.

The page is authored as ES modules (``web/src/*.js``) because that is how it stays
readable against the Python engine it mirrors -- one file per module, same names.
Modules need an HTTP origin, though, so opening ``web/index.html`` straight off the
disk fails on CORS.  This writes ``web/dist/index.html``: the same page with every
module concatenated in dependency order and the reference cases embedded, so it
runs from a ``file://`` URL with no server and no network.

Usage:  uv run python tools/bundle_web.py
"""

from __future__ import annotations

import base64
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
SRC = WEB / "src"
OUT = WEB / "dist" / "index.html"

IMPORT_RE = re.compile(r"^\s*import\s+[^;]*?from\s+[\"']([^\"']+)[\"']\s*;?\s*$", re.M)
BARE_IMPORT_RE = re.compile(r"^\s*import\s+[\"'][^\"']+[\"']\s*;?\s*$", re.M)
EXPORT_RE = re.compile(r"^(\s*)export\s+(?=(?:default\s+)?(?:const|let|var|function|class|async))", re.M)
EXPORT_LIST_RE = re.compile(r"^\s*export\s*\{[^}]*\}\s*;?\s*$", re.M)
EXPORT_STAR_RE = re.compile(r"^\s*export\s+\*[^;]*;\s*$", re.M)
NAMESPACE_IMPORT_RE = re.compile(r"^\s*import\s+\*\s+as\s+(\w+)\s+from\s+[\"']([^\"']+)[\"']\s*;?\s*$", re.M)
FONT_RE = re.compile(r'url\("\./fonts/([\w.-]+\.woff2)"\)')
DECL_RE = re.compile(r"^(?:export\s+)?(?:async\s+)?(?:const|let|var|function|class)\s+(\w+)", re.M)


def resolve(spec: str, importer: Path) -> Path:
    return (importer.parent / spec).resolve()


def collect(entry: Path, seen: dict[Path, str], order: list[Path]) -> None:
    """Depth-first, so a module is emitted after everything it imports."""
    entry = entry.resolve()
    if entry in seen:
        return
    seen[entry] = ""  # mark in progress, breaking any cycle
    text = entry.read_text()
    for spec in IMPORT_RE.findall(text) + [m[1] for m in NAMESPACE_IMPORT_RE.findall(text)]:
        if spec.startswith("."):
            collect(resolve(spec, entry), seen, order)
    seen[entry] = text
    order.append(entry)


def namespace_shims(text: str, path: Path) -> list[str]:
    """`import * as C from "./x.js"` becomes a plain object of that module's exports."""
    shims = []
    for alias, spec in NAMESPACE_IMPORT_RE.findall(text):
        mod = resolve(spec, path)
        src = mod.read_text()
        names = sorted(set(re.findall(r"^\s*export\s+(?:async\s+)?(?:const|let|var|function|class)\s+(\w+)", src, re.M)))
        for m in EXPORT_LIST_RE.finditer(src):
            names.extend(n.strip().split(" as ")[-1].strip() for n in m.group(0).split("{")[1].split("}")[0].split(",") if n.strip())
        names = sorted(set(n for n in names if n))
        shims.append(f"const {alias} = {{ {', '.join(names)} }};")
    return shims


def strip_module_syntax(text: str) -> str:
    text = NAMESPACE_IMPORT_RE.sub("", text)
    text = IMPORT_RE.sub("", text)
    text = BARE_IMPORT_RE.sub("", text)
    text = EXPORT_LIST_RE.sub("", text)
    text = EXPORT_STAR_RE.sub("", text)
    text = EXPORT_RE.sub(r"\1", text)
    return text


def collisions(seen: dict[Path, str], order: list[Path]) -> list[str]:
    """Top-level names declared in two modules.

    Every module lands in one scope here, so two modules that each declare `const
    el` produce a file the browser refuses to parse -- and nothing else in the
    build would notice, because the modular page runs fine.
    """
    owner: dict[str, str] = {}
    clashes = []
    for path in order:
        for name in DECL_RE.findall(seen[path]):
            if name in owner and owner[name] != path.name:
                clashes.append(f"{name} (in {owner[name]} and {path.name})")
            owner.setdefault(name, path.name)
    return clashes


def bundle(entry: Path) -> tuple[str, int]:
    """Every module `entry` reaches, concatenated dependency-first, module syntax gone."""
    seen: dict[Path, str] = {}
    order: list[Path] = []
    collect(entry, seen, order)

    clash = collisions(seen, order)
    if clash:
        raise SystemExit(f"{entry.name}: duplicate top-level names would not parse: {', '.join(clash)}")

    marker = f"// ===== {entry.relative_to(WEB)}"
    chunks, shims = [], []
    for path in order:
        text = seen[path]
        shims.extend(namespace_shims(text, path))
        rel = path.relative_to(WEB)
        chunks.append(f"// ===== {rel} " + "=" * max(0, 62 - len(str(rel))) + "\n" + strip_module_syntax(text))

    # The namespace shims must sit after the modules they name.
    body = "\n".join(chunks)
    if shims:
        body = body.replace(marker, "\n".join(dict.fromkeys(shims)) + "\n\n" + marker, 1)
    return body, len(order)


def main() -> int:
    entry = SRC / "app.js"
    worker_entry = SRC / "worker.js"
    for f in (entry, worker_entry):
        if not f.exists():
            print(f"missing {f}", file=sys.stderr)
            return 1

    body, n_modules = bundle(entry)

    # The worker cannot `importScripts` anything here -- there are no separate files
    # left -- so its whole bundle travels as a string and is loaded from a blob URL.
    # Imports are stripped, so it is a classic worker, which is also the only kind a
    # blob URL can be in every browser this needs to run in.
    worker_body, n_worker = bundle(worker_entry)
    worker_literal = json.dumps(worker_body).replace("</", "<\\/")

    cases = json.loads((WEB / "reference_cases.json").read_text())
    html = (WEB / "index.html").read_text()
    inline = (
        "<script>window.__SPAR_CASES__ = "
        + json.dumps(cases, separators=(",", ":"))
        + ";</script>\n<script>window.__SPAR_WORKER_SRC__ = "
        + worker_literal
        + ";</script>\n<script type=\"module\">\n"
        + body
        + "\n</script>\n"
    )
    html = html.replace('<script src="./cases.js"></script>\n', "")  # inlined below instead
    html = html.replace('<script type="module" src="./src/app.js"></script>', inline)

    # The self-hosted fonts travel as data URIs, so the bundle needs no network
    # and no files beside it to set its type.
    def font_uri(m: re.Match) -> str:
        data = (WEB / "fonts" / m.group(1)).read_bytes()
        return f'url("data:font/woff2;base64,{base64.b64encode(data).decode()}")'

    html, n_fonts = FONT_RE.subn(font_uri, html)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html)
    print(f"wrote {OUT}  ({OUT.stat().st_size / 1024:.0f} kB, {n_modules} modules inlined)")
    print(f"  worker: {n_worker} modules, {len(worker_body) / 1024:.0f} kB as a blob source")
    print(f"  fonts: {n_fonts} faces inlined")
    print("  open it directly in a browser -- no server, no network")
    print("  a file:// origin cannot build the blob worker; the page falls back to the main thread")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
