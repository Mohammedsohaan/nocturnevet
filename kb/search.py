"""Lightweight offline BM25 retriever for clean-room feline KB cards.

Pure Python, zero external dependencies. Reuses Hinglish normalization maps
bundled inside kb/index.json (sourced from guardrails/feline_rules.json).
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

DEFAULT_INDEX_PATH = Path(__file__).resolve().parent / "index.json"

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

_CACHED_INDEX: dict[str, Any] | None = None
_CACHED_PATH: Path | None = None


def _load_index(index_path: Path | str = DEFAULT_INDEX_PATH) -> dict[str, Any]:
    global _CACHED_INDEX, _CACHED_PATH
    path = Path(index_path).resolve()
    if _CACHED_INDEX is None or _CACHED_PATH != path:
        with path.open("r", encoding="utf-8") as fh:
            _CACHED_INDEX = json.load(fh)
        _CACHED_PATH = path
    return _CACHED_INDEX


def _normalize_query(
    query: str,
    hinglish_phrases: list[list[str]],
    hinglish_tokens: dict[str, str],
) -> tuple[str, list[str]]:
    s = unicodedata.normalize("NFC", query or "").lower()
    s = _NON_ALNUM_RE.sub(" ", s)
    s = _MULTI_SPACE_RE.sub(" ", s).strip()

    # Preserve raw lowercase normalized string before Hinglish mapping so
    # direct Hinglish aliases (like "susu", "pyaz", "all out") still match keywords.
    raw_tokens = [t for t in s.split() if t not in _STOPWORDS and len(t) >= 2]

    mapped = s
    for src, dst in sorted(hinglish_phrases, key=lambda p: len(p[0]), reverse=True):
        mapped = re.sub(rf"\b{re.escape(src.lower())}\b", dst.lower(), mapped)
    mapped_tokens = [
        hinglish_tokens.get(t, t)
        for t in mapped.split()
    ]
    mapped_str = _MULTI_SPACE_RE.sub(" ", " ".join(mapped_tokens)).strip()
    filtered_mapped = [
        t for t in mapped_str.split() if t not in _STOPWORDS and len(t) >= 2
    ]

    # Combine deduplicated tokens from both raw and Hinglish-normalized query
    seen: set[str] = set()
    combined: list[str] = []
    for tok in filtered_mapped + raw_tokens:
        if tok not in seen:
            seen.add(tok)
            combined.append(tok)

    return mapped_str, combined


def search_cards(
    query: str,
    top_k: int = 3,
    index_path: Path | str = DEFAULT_INDEX_PATH,
) -> list[dict[str, Any]]:
    """Return top-k clean-room feline cards scored via BM25 + title/keyword boost."""
    if top_k <= 0 or not (query or "").strip():
        return []

    index = _load_index(index_path)
    bm25_cfg = index["bm25"]
    k1 = float(bm25_cfg["k1"])
    b = float(bm25_cfg["b"])
    avg_dl = float(bm25_cfg["avg_dl"]) or 1.0
    idf: dict[str, float] = index["idf"]
    hinglish_phrases: list[list[str]] = index.get("hinglish_phrases", [])
    hinglish_tokens: dict[str, str] = index.get("hinglish_tokens", {})

    norm_query, q_tokens = _normalize_query(query, hinglish_phrases, hinglish_tokens)
    if not q_tokens:
        return []

    raw_lower = _MULTI_SPACE_RE.sub(" ", _NON_ALNUM_RE.sub(" ", query.lower())).strip()
    scored: list[tuple[float, dict[str, Any]]] = []

    for doc in index["docs"]:
        tf: dict[str, int] = doc["tf"]
        dl = float(doc["dl"]) or 1.0
        denom_norm = k1 * (1.0 - b + b * (dl / avg_dl))

        score = 0.0
        for tok in q_tokens:
            freq = tf.get(tok, 0)
            if freq <= 0:
                continue
            w = idf.get(tok, 0.0)
            score += w * ((freq * (k1 + 1.0)) / (freq + denom_norm))

        # Exact phrase boost on title & keywords (helps "dolo 650", "all out", "lily safe")
        title_lower = doc["title"].lower()
        kw_lower = [k.lower() for k in doc["keywords"]]
        if raw_lower and raw_lower in title_lower:
            score += 4.0
        elif norm_query and norm_query in title_lower:
            score += 3.0

        for kw in kw_lower:
            if len(kw) >= 4 and (kw in raw_lower or kw in norm_query):
                score += 2.5

        if score > 0.0:
            scored.append((score, doc))

    scored.sort(key=lambda item: (-item[0], item[1]["card_id"]))

    results: list[dict[str, Any]] = []
    for score, doc in scored[:top_k]:
        results.append(
            {
                "card_id": doc["card_id"],
                "score": round(score, 4),
                "title": doc["title"],
                "category": doc["category"],
                "urgency_ceiling": doc["urgency_ceiling"],
                "summary": doc["summary"],
                "safe_steps_tonight": doc["safe_steps_tonight"],
                "do_not_do": doc["do_not_do"],
                "red_flags_to_escalate": doc["red_flags_to_escalate"],
                "source_org": doc["source_org"],
                "source_url": doc["source_url"],
                "last_verified_date": doc["last_verified_date"],
            }
        )
    return results
