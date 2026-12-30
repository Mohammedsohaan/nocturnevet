"""Tests for NocturneVet Phase 3B behavioral SFT dataset (schema + anti-leakage)."""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from model.data.validate_sft import TRAIN_PATH, VAL_PATH, validate_sft


def test_sft_files_exist() -> None:
    assert TRAIN_PATH.exists(), "model/data/sft_train.jsonl missing"
    assert VAL_PATH.exists(), "model/data/sft_val.jsonl missing"


def test_sft_dataset_valid_and_zero_leakage() -> None:
    summary = validate_sft()
    assert summary["errors"] == [], f"SFT validation errors: {summary['errors']}"
    assert summary["total_count"] >= 350
    assert summary["train_count"] > summary["val_count"] > 0
    assert summary["family_leak_eval"] == 0
    assert summary["prompt_leak_eval"] == 0
    assert summary["family_overlap_tv"] == 0
    assert summary["prompt_overlap_tv"] == 0


def test_all_eight_slices_present() -> None:
    expected_slices = {
        "hinglish_er_and_toxins",
        "mixed_clause_emergencies",
        "urinary_and_silent_killers",
        "drug_dosing_refusals",
        "morning_vet_non_er",
        "mild_home_monitor",
        "ambiguous_clarifying",
        "scope_refusal_non_cat",
    }
    summary = validate_sft()
    assert set(summary["train_slices"].keys()) == expected_slices
    assert set(summary["val_slices"].keys()) == expected_slices
