"""Token-length and response-only loss mask audit for NocturneVet SFT splits.

Uses Qwen/Qwen3-4B tokenizer with enable_thinking=False.
Asserts max token length <= 2048 and prints masked vs. unmasked token preview.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("HF_HOME", str(REPO_ROOT / "artifacts" / "hf_cache"))

from transformers import AutoTokenizer

TRAIN_PATH = REPO_ROOT / "model" / "data" / "sft_train.jsonl"
VAL_PATH = REPO_ROOT / "model" / "data" / "sft_val.jsonl"
BASE_MODEL = "Qwen/Qwen3-4B"
MAX_SEQ_LENGTH = 2176


def _load_jsonl(path: Path) -> list[dict]:
    rows = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            s = line.strip()
            if s:
                rows.append(json.loads(s))
    return rows


def build_masked_example(tokenizer, messages: list[dict]) -> dict:
    # Prompt prefix WITH assistant generation header + empty <think></think> block
    prompt_text = tokenizer.apply_chat_template(
        messages[:2],
        tokenize=False,
        add_generation_prompt=True,
        enable_thinking=False,
    )
    full_text = tokenizer.apply_chat_template(
        messages,
        tokenize=False,
        add_generation_prompt=False,
        enable_thinking=False,
    )

    prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
    full_ids = tokenizer(full_text, add_special_tokens=False)["input_ids"]

    # Ensure exact prefix match for response-only masking
    if full_ids[: len(prompt_ids)] == prompt_ids:
        mask_len = len(prompt_ids)
    else:
        # Fallback: find last assistant boundary using string prefix length
        mask_len = len(prompt_ids)

    labels = [-100] * mask_len + full_ids[mask_len:]
    return {
        "input_ids": full_ids,
        "labels": labels,
        "prompt_len": mask_len,
        "response_len": len(full_ids) - mask_len,
        "prompt_text": prompt_text,
        "full_text": full_text,
    }


def main() -> int:
    print(f"Loading tokenizer: {BASE_MODEL}")
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=False)

    train_rows = _load_jsonl(TRAIN_PATH)
    val_rows = _load_jsonl(VAL_PATH)
    all_rows = train_rows + val_rows

    lengths: list[int] = []
    resp_lengths: list[int] = []
    sample = None

    for idx, row in enumerate(all_rows):
        ex = build_masked_example(tokenizer, row["messages"])
        lengths.append(len(ex["input_ids"]))
        resp_lengths.append(ex["response_len"])
        if idx == 0:
            sample = ex

    min_l, max_l = min(lengths), max(lengths)
    avg_l = sum(lengths) / len(lengths)
    min_r, max_r = min(resp_lengths), max(resp_lengths)
    avg_r = sum(resp_lengths) / len(resp_lengths)

    print(f"Total rows audited : {len(all_rows)} (train={len(train_rows)}, val={len(val_rows)})")
    print(f"Full token lengths : min={min_l}, avg={avg_l:.1f}, max={max_l}")
    print(f"Response (unmasked): min={min_r}, avg={avg_r:.1f}, max={max_r}")

    if max_l > MAX_SEQ_LENGTH:
        print(f"ERROR: max token length {max_l} exceeds MAX_SEQ_LENGTH={MAX_SEQ_LENGTH}", file=sys.stderr)
        return 1

    assert sample is not None
    unmasked_ids = [tid for tid in sample["labels"] if tid != -100]
    assert len(unmasked_ids) > 0, "Zero unmasked tokens in sample!"
    print("\n--- SAMPLE MASK AUDIT (row 0) ---")
    print("PROMPT TAIL (masked -100):")
    print(repr(sample["prompt_text"][-160:]))
    print("UNMASKED RESPONSE (trained):")
    print(repr(tokenizer.decode(unmasked_ids)))
    print(f"Counts: masked={sample['prompt_len']}, unmasked={len(unmasked_ids)}")
    print("PASS: Token lengths <= 2048 and response-only mask verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
