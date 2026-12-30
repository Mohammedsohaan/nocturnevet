"""Cross-platform repository hygiene check (Windows & Linux).

Verifies:
1. Zero UTF-8 BOMs across all tracked text extensions.
2. All JSON files parse cleanly.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]

SKIP_DIRS = {
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    "node_modules",
    ".git",
    "artifacts",
    ".venv-train",
    "pass1_lora",
}

TRACKED_EXTS = {
    ".py",
    ".json",
    ".jsonl",
    ".md",
    ".ps1",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".css",
    ".html",
    ".yml",
    ".yaml",
    ".toml",
    ".txt",
    ".sha256",
    ".editorconfig",
    ".gitignore",
    ".example",
}

TRACKED_NAMES = {".editorconfig", ".gitignore", ".env.example"}


def iter_repo_files(root: Path):
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        yield path


def main() -> int:
    bom_files: list[str] = []
    json_errors: list[str] = []
    checked = 0
    json_count = 0

    for path in iter_repo_files(REPO_ROOT):
        rel = path.relative_to(REPO_ROOT).as_posix()
        ext = path.suffix.lower()
        name = path.name.lower()

        if ext in TRACKED_EXTS or name in TRACKED_NAMES:
            checked += 1
            raw = path.read_bytes()
            if raw.startswith(b"\xef\xbb\xbf"):
                bom_files.append(rel)

        if ext == ".json":
            json_count += 1
            try:
                with path.open("r", encoding="utf-8") as fh:
                    json.load(fh)
            except Exception as exc:  # noqa: BLE001
                json_errors.append(f"{rel}: {exc}")

    if bom_files:
        print("FAIL: UTF-8 BOM detected in:", file=sys.stderr)
        for rel in bom_files:
            print(f"  - {rel}", file=sys.stderr)
        return 1

    if json_errors:
        print("FAIL: Invalid JSON file(s):", file=sys.stderr)
        for err in json_errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(f"PASS: Zero UTF-8 BOMs across {checked} checked file(s).")
    print(f"PASS: {json_count} JSON file(s) parsed cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
