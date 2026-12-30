"""Build compact offline BM25 index (kb/index.json) from clean-room feline cards.

Pure Python, zero external dependencies. Produces a portable JSON index (<200 KB)
usable by both Python (kb/search.py) and the browser PWA (Cloudflare Pages).
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
CARDS_DIR = Path(__file__).resolve().parent / "cards"
RULES_PATH = REPO_ROOT / "guardrails" / "feline_rules.json"
INDEX_PATH = Path(__file__).resolve().parent / "index.json"

_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has",
        "have", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to",
        "was", "were", "will", "with", "my", "your", "our", "me", "i", "she",
        "he", "her", "his", "if", "so", "up", "into", "after", "before", "while",
        "when", "then", "than", "also", "very", "just", "any", "all", "can",
    }
)

_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_MULTI_SPACE_RE = re.compile(r"\s+")


def load_hinglish_maps(rules_path: Path = RULES_PATH) -> tuple[list[list[str]], dict[str, str]]:
    with rules_path.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    phrases = data.get("hinglish_phrases", [])
    tokens = data.get("hinglish_tokens", {})
    return phrases, tokens


def normalize_text(
    text: str,
    hinglish_phrases: list[list[str]],
    hinglish_tokens: dict[str, str],
) -> str:
    s = unicodedata.normalize("NFC", text).lower()
    s = _NON_ALNUM_RE.sub(" ", s)
    s = _MULTI_SPACE_RE.sub(" ", s).strip()

    for src, dst in sorted(hinglish_phrases, key=lambda p: len(p[0]), reverse=True):
        s = re.sub(rf"\b{re.escape(src.lower())}\b", dst.lower(), s)

    mapped = [hinglish_tokens.get(tok, tok) for tok in s.split()]
    return _MULTI_SPACE_RE.sub(" ", " ".join(mapped)).strip()


def tokenize(
    text: str,
    hinglish_phrases: list[list[str]],
    hinglish_tokens: dict[str, str],
) -> list[str]:
    norm = normalize_text(text, hinglish_phrases, hinglish_tokens)
    tokens: list[str] = []
    for tok in norm.split():
        if tok in _STOPWORDS or len(tok) < 2:
            continue
        tokens.append(tok)
    return tokens


def load_all_cards(cards_dir: Path = CARDS_DIR) -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []
    for json_file in sorted(cards_dir.glob("*.json")):
        with json_file.open("r", encoding="utf-8") as fh:
            payload = json.load(fh)
        if isinstance(payload, list):
            cards.extend(payload)
        elif isinstance(payload, dict):
            cards.append(payload)
        else:
            raise ValueError(f"Unsupported card format in {json_file}")
    return cards


def build_index(
    cards_dir: Path = CARDS_DIR,
    output_path: Path = INDEX_PATH,
    rules_path: Path = RULES_PATH,
) -> dict[str, Any]:
    hinglish_phrases, hinglish_tokens = load_hinglish_maps(rules_path)
    cards = load_all_cards(cards_dir)
    n_docs = len(cards)
    if n_docs == 0:
        raise ValueError(f"No cards found in {cards_dir}")

    # Field weights: boost title and keywords cleanly inside compact tf maps
    title_weight = 3
    kw_weight = 3
    body_weight = 1

    doc_entries: list[dict[str, Any]] = []
    df_counter: Counter[str] = Counter()
    total_len = 0

    for card in cards:
        title_toks = tokenize(card["title"], hinglish_phrases, hinglish_tokens)
        kw_toks = tokenize(" ".join(card["keywords"]), hinglish_phrases, hinglish_tokens)
        body_text = " ".join(
            [
                card["summary"],
                " ".join(card["safe_steps_tonight"]),
                " ".join(card["do_not_do"]),
                " ".join(card["red_flags_to_escalate"]),
            ]
        )
        body_toks = tokenize(body_text, hinglish_phrases, hinglish_tokens)

        tf: Counter[str] = Counter()
        for tok in title_toks:
            tf[tok] += title_weight
        for tok in kw_toks:
            tf[tok] += kw_weight
        for tok in body_toks:
            tf[tok] += body_weight

        # Keep raw length as unweighted token count for balanced BM25 length norm
        raw_len = len(title_toks) + len(kw_toks) + len(body_toks)
        total_len += raw_len

        for term in tf:
            df_counter[term] += 1

        # Store compact card metadata + weighted term frequencies
        doc_entries.append(
            {
                "card_id": card["card_id"],
                "title": card["title"],
                "category": card["category"],
                "urgency_ceiling": card["urgency_ceiling"],
                "summary": card["summary"],
                "safe_steps_tonight": card["safe_steps_tonight"],
                "do_not_do": card["do_not_do"],
                "red_flags_to_escalate": card["red_flags_to_escalate"],
                "keywords": card["keywords"],
                "source_org": card["source_org"],
                "source_url": card["source_url"],
                "last_verified_date": card["last_verified_date"],
                "dl": raw_len,
                "tf": dict(sorted(tf.items())),
            }
        )

    avg_dl = total_len / n_docs
    idf: dict[str, float] = {}
    for term, df in sorted(df_counter.items()):
        # Standard BM25+ smoothed IDF (always positive)
        val = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
        idf[term] = round(val, 4)

    index_obj: dict[str, Any] = {
        "schema_version": "1.0",
        "bm25": {
            "k1": 1.5,
            "b": 0.75,
            "avg_dl": round(avg_dl, 3),
            "n_docs": n_docs,
        },
        "hinglish_phrases": hinglish_phrases,
        "hinglish_tokens": hinglish_tokens,
        "idf": idf,
        "docs": doc_entries,
    }

    output_path.write_text(
        json.dumps(index_obj, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
        newline="\n",
    )
    return index_obj


def main() -> int:
    index_obj = build_index()
    size_bytes = INDEX_PATH.stat().st_size
    size_kb = size_bytes / 1024.0
    print(
        f"Built {INDEX_PATH.name}: {index_obj['bm25']['n_docs']} cards, "
        f"{len(index_obj['idf'])} unique terms, {size_kb:.2f} KB ({size_bytes} bytes)"
    )
    if size_bytes >= 200 * 1024:
        print(f"ERROR: index.json exceeded 200 KB budget ({size_kb:.2f} KB)")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
