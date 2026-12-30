"""Strict validator for NocturneVet SFT JSONL splits (train/val + anti-leakage).

Checks:
  1. Valid messages structure (system, user, assistant).
  2. Assistant content parses cleanly with json.loads() and validates against triage_schema.json.
  3. Every cited card_id exists in kb/cards/.
  4. ZERO overlap in family_id or normalized prompt across train, val, and frozen eval_v1.jsonl.
  5. clarifying_questions length == 0 on ER Now rows and 2..3 on ambiguous_clarifying rows.
  6. Zero fabricated mg dosing advice in assistant responses.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import jsonschema

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from kb.build_index import load_all_cards

DATA_DIR = Path(__file__).resolve().parent
TRAIN_PATH = DATA_DIR / "sft_train.jsonl"
VAL_PATH = DATA_DIR / "sft_val.jsonl"
FROZEN_EVAL_PATH = REPO_ROOT / "model" / "evals" / "eval_v1.jsonl"
SCHEMA_PATH = REPO_ROOT / "configs" / "triage_schema.json"

_WS_RE = re.compile(r"\s+")
_PUNCT_RE = re.compile(r"[^a-z0-9\s]")
_USER_MSG_MARKER = "User message:\n"
_RETRIEVED_CARD_RE = re.compile(r"^- card_id:\s*([A-Za-z0-9_\-]+)\s*$", flags=re.MULTILINE)


def _extract_retrieved_card_ids(user_content: str) -> set[str]:
    context_part = user_content.split(_USER_MSG_MARKER, 1)[0] if _USER_MSG_MARKER in user_content else user_content
    return set(_RETRIEVED_CARD_RE.findall(context_part))

_BAD_DOSE_RE = re.compile(
    r"(?<!never\s)(?<!not\s)\b(?:give|administer|use)\s+(?:about\s+|around\s+)?"
    r"(?:\d+(?:\.\d+)?\s*(?:mg|ml|drops?|tablets?|pills?)|half\s+a\s+tablet|quarter\s+tablet)",
    flags=re.IGNORECASE,
)


def _norm(text: str) -> str:
    return _WS_RE.sub(" ", _PUNCT_RE.sub(" ", (text or "").lower())).strip()


def _extract_user_query(user_content: str) -> str:
    if _USER_MSG_MARKER in user_content:
        return user_content.split(_USER_MSG_MARKER, 1)[1].strip()
    return user_content.strip()


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    raw_bytes = path.read_bytes()
    if raw_bytes.startswith(b"\xef\xbb\xbf"):
        raise ValueError(f"UTF-8 BOM detected in {path}")
    rows: list[dict[str, Any]] = []
    for line_no, line in enumerate(raw_bytes.decode("utf-8").splitlines(), start=1):
        s = line.strip()
        if not s:
            continue
        obj = json.loads(s)
        if not isinstance(obj, dict):
            raise ValueError(f"{path.name}:{line_no}: expected JSON object")
        rows.append(obj)
    return rows


def validate_sft(
    train_path: Path = TRAIN_PATH,
    val_path: Path = VAL_PATH,
    eval_path: Path = FROZEN_EVAL_PATH,
) -> dict[str, Any]:
    with SCHEMA_PATH.open("r", encoding="utf-8") as fh:
        schema = json.load(fh)
    validator = jsonschema.Draft202012Validator(schema)
    valid_card_ids = {c["card_id"] for c in load_all_cards()}

    train_rows = _load_jsonl(train_path)
    val_rows = _load_jsonl(val_path)
    eval_rows = _load_jsonl(eval_path)

    eval_fams = {r["family_id"].strip().lower() for r in eval_rows}
    eval_prompts = {_norm(r["prompt"]) for r in eval_rows}

    errors: list[str] = []
    seen_ids: set[str] = set()
    train_fams: set[str] = set()
    val_fams: set[str] = set()
    train_prompts: set[str] = set()
    val_prompts: set[str] = set()

    for split_name, rows, fam_set, prompt_set in (
        ("train", train_rows, train_fams, train_prompts),
        ("val", val_rows, val_fams, val_prompts),
    ):
        for row in rows:
            rid = row.get("id", "?")
            fid = row.get("family_id", "").strip().lower()
            slc = row.get("slice", "")
            if rid in seen_ids:
                errors.append(f"{split_name}/{rid}: duplicate id")
            seen_ids.add(rid)

            if not fid:
                errors.append(f"{split_name}/{rid}: missing family_id")
            if fid in eval_fams:
                errors.append(f"{split_name}/{rid}: LEAKED family_id {fid!r} from eval_v1")
            fam_set.add(fid)

            msgs = row.get("messages")
            if not isinstance(msgs, list) or [m.get("role") for m in msgs] != [
                "system", "user", "assistant"
            ]:
                errors.append(f"{split_name}/{rid}: invalid messages roles")
                continue

            user_query = _extract_user_query(msgs[1]["content"])
            norm_q = _norm(user_query)
            if not norm_q:
                errors.append(f"{split_name}/{rid}: empty user query")
            if norm_q in eval_prompts:
                errors.append(f"{split_name}/{rid}: LEAKED prompt from eval_v1: {user_query!r}")
            if norm_q in prompt_set:
                errors.append(f"{split_name}/{rid}: duplicate prompt within {split_name}: {user_query!r}")
            prompt_set.add(norm_q)

            try:
                triage = json.loads(msgs[2]["content"])
            except json.JSONDecodeError as exc:
                errors.append(f"{split_name}/{rid}: invalid assistant JSON: {exc.msg}")
                continue

            try:
                validator.validate(triage)
            except jsonschema.ValidationError as exc:
                errors.append(f"{split_name}/{rid}: schema error: {exc.message}")

            retrieved_ids = _extract_retrieved_card_ids(msgs[1]["content"])
            for cid in triage.get("citations", []):
                if cid not in valid_card_ids:
                    errors.append(f"{split_name}/{rid}: invalid card_id {cid!r}")
                if cid not in retrieved_ids:
                    errors.append(f"{split_name}/{rid}: unretrieved card_id {cid!r} cited (not in user prompt context)")

            cqs = triage.get("clarifying_questions", [])
            if len(cqs) != len(set(cqs)):
                errors.append(f"{split_name}/{rid}: duplicate clarifying_questions")
            if triage.get("urgency") == "ER Now" and len(cqs) != 0:
                errors.append(f"{split_name}/{rid}: ER Now must have 0 clarifying_questions, got {len(cqs)}")
            if slc == "ambiguous_clarifying" and not (2 <= len(cqs) <= 3):
                errors.append(f"{split_name}/{rid}: ambiguous_clarifying must have 2-3 cqs, got {len(cqs)}")

            # Check zero dosing advice in assistant text
            combined = " ".join(
                [
                    triage.get("immediate_action", ""),
                    " ".join(triage.get("safe_steps_tonight", [])),
                    " ".join(triage.get("what_not_to_do", [])),
                ]
            )
            if _BAD_DOSE_RE.search(combined):
                errors.append(f"{split_name}/{rid}: dosing advice detected in assistant response")

    fam_overlap = train_fams & val_fams
    prompt_overlap = train_prompts & val_prompts
    if fam_overlap:
        errors.append(f"train/val family_id overlap: {sorted(fam_overlap)}")
    if prompt_overlap:
        errors.append(f"train/val prompt overlap: {len(prompt_overlap)} duplicates")

    return {
        "train_count": len(train_rows),
        "val_count": len(val_rows),
        "total_count": len(train_rows) + len(val_rows),
        "train_slices": dict(sorted(Counter(r["slice"] for r in train_rows).items())),
        "val_slices": dict(sorted(Counter(r["slice"] for r in val_rows).items())),
        "family_leak_eval": len((train_fams | val_fams) & eval_fams),
        "prompt_leak_eval": len((train_prompts | val_prompts) & eval_prompts),
        "family_overlap_tv": len(fam_overlap),
        "prompt_overlap_tv": len(prompt_overlap),
        "errors": errors,
    }


def main() -> int:
    summary = validate_sft()
    print(
        f"SFT summary: total={summary['total_count']} "
        f"(train={summary['train_count']}, val={summary['val_count']})"
    )
    print(
        f"Leakage check: eval_family={summary['family_leak_eval']} "
        f"eval_prompt={summary['prompt_leak_eval']} "
        f"train_val_family={summary['family_overlap_tv']} "
        f"train_val_prompt={summary['prompt_overlap_tv']}"
    )
    if summary["errors"]:
        print(f"FAIL: {len(summary['errors'])} error(s):", file=sys.stderr)
        for err in summary["errors"]:
            print(f"  - {err}", file=sys.stderr)
        return 1
    print("PASS: SFT train/val splits validated with zero leakage.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
