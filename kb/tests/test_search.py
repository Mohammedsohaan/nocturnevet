"""Schema, size budget, and top-3 BM25 retrieval tests for NocturneVet Phase 2."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import jsonschema
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from kb.build_index import INDEX_PATH, load_all_cards
from kb.search import search_cards

SCHEMA_PATH = REPO_ROOT / "configs" / "kb_card_schema.json"


@pytest.fixture(scope="module")
def cards() -> list[dict]:
    return load_all_cards()


@pytest.fixture(scope="module")
def validator() -> jsonschema.Draft202012Validator:
    with SCHEMA_PATH.open("r", encoding="utf-8") as fh:
        schema = json.load(fh)
    return jsonschema.Draft202012Validator(schema)


def test_card_count_and_uniqueness(cards: list[dict]) -> None:
    assert len(cards) == 100, f"Expected 40 starter cards, got {len(cards)}"
    ids = [c["card_id"] for c in cards]
    assert len(ids) == len(set(ids)), "Duplicate card_id detected"


def test_all_cards_match_schema_and_safety_rules(
    cards: list[dict],
    validator: jsonschema.Draft202012Validator,
) -> None:
    for card in cards:
        validator.validate(card)
        assert card["summary"].strip() != ""
        assert len(card["do_not_do"]) >= 1
        assert card["source_url"].startswith("https://")
        assert all(item.strip() for item in card["do_not_do"])
        assert all(item.strip() for item in card["safe_steps_tonight"])

    by_id = {c["card_id"]: c for c in cards}
    # Permethrin & pyrethroid cards MUST retain the aspiration warning
    for pid in ("cat_permethrin_01", "cat_pyrethroid_01"):
        dont_text = " ".join(by_id[pid]["do_not_do"]).lower()
        assert "do not induce vomiting" in dont_text
        assert "hydrocarbon solvent aspiration risk" in dont_text


def test_index_json_exists_and_under_200kb() -> None:
    assert INDEX_PATH.exists(), "kb/index.json has not been built yet"
    import gzip
    raw_bytes = INDEX_PATH.read_bytes()
    gz_bytes = len(gzip.compress(raw_bytes))
    assert gz_bytes < 200 * 1024, f"kb/index.json gzipped too large: {gz_bytes / 1024:.2f} KB"


@pytest.mark.parametrize(
    "query,expected_card_id",
    [
        ("dolo 650", "cat_paracetamol_01"),
        ("gave my cat half a crocin tablet", "cat_paracetamol_01"),
        ("combiflam painkiller for cat", "cat_nsaid_01"),
        ("brufen or disprin tablet", "cat_nsaid_01"),
        ("all out refill mosquito liquidator", "cat_pyrethroid_01"),
        ("good knight spray room", "cat_pyrethroid_01"),
        ("put dog flea drops on my cat", "cat_permethrin_01"),
        ("cat chewed lily pollen", "cat_lily_01"),
        ("lily safe", "cat_preventive_lilies_01"),
        ("can cats eat garlic", "cat_preventive_foods_01"),
        ("pyaz lahsun curry", "cat_allium_01"),
        ("chuha maarne ki dawa", "cat_rodenticide_01"),
        ("antifreeze puddle garage", "cat_antifreeze_01"),
        ("vicks vaporub on cat nose", "cat_essential_oils_01"),
        ("susu nahi aa raha", "cat_urinary_blockage_01"),
        ("open mouth breathing blue gums", "cat_respiratory_01"),
        ("dragging back legs cold paws", "cat_saddle_thrombus_01"),
        ("daura pad raha seizure", "cat_seizure_01"),
        ("newborn kitten is cold and limp", "cat_neonatal_01"),
        ("not eating for 48 hours fatty liver", "cat_anorexia_01"),
        ("mild squinting watery eye", "cat_eye_squint_01"),
        ("two episodes of soft stool", "cat_soft_stool_01"),
        ("dark brown ear wax head shaking", "cat_ear_signs_01"),
        ("hairball", "cat_hairball_01"),
    ],
)
def test_top3_bm25_retrieval_hits(query: str, expected_card_id: str) -> None:
    hits = search_cards(query, top_k=3)
    assert len(hits) >= 1, f"No results returned for {query!r}"
    hit_ids = [h["card_id"] for h in hits]
    assert expected_card_id in hit_ids, (
        f"Expected {expected_card_id!r} in top-3 for {query!r}, got {hit_ids}"
    )
