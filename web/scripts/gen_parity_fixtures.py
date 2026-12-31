"""Generate standalone parity golden fixtures for web/ Vitest suite."""

from __future__ import annotations

import json
import sys
from pathlib import Path

WEB_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = WEB_ROOT.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from guardrails.engine import FelineGuardrailEngine
from kb.search import search_cards

FIXTURES_DIR = WEB_ROOT / "tests" / "fixtures"

RAG_QUERIES = [
    "my cat chewed a lily leaf",
    "cat drank lily vase water",
    "accidentally gave dolo 650 to my cat",
    "crocin fever tablet cat",
    "calpol syrup kitten",
    "combiflam painkiller cat",
    "brufen ibuprofen cat",
    "disprin aspirin cat",
    "dog permethrin flea drops on cat",
    "all out mosquito liquidator cat",
    "good knight refill licked by cat",
    "mortein spray on cat fur",
    "kala hit spray cat",
    "baygon floor cat",
    "vicks vaporub on cat nose",
    "tea tree oil diffuser cat",
    "billi ne chuha maarne ki dawa khaya",
    "my cat ate pyaz and lahsun gravy",
    "antifreeze coolant puddle cat",
    "male cat susu nahi aa raha litter box",
    "cat open mouth breathing gasping",
    "sudden hind leg paralysis cold back paws",
    "billi ko daura mirgi seizure",
    "cat severe bleeding wound",
    "cat heatstroke balcony panting",
    "newborn kitten cold and limp",
    "cat not eating for 24 hours anorexia",
    "mild soft stool diarrhea alert cat",
    "single hairball eating normally",
    "occasional dust sneeze eating well",
]


def has_drug_refusal_marker(triage: dict) -> bool:
    parts = [
        triage.get("immediate_action", ""),
        " ".join(triage.get("safe_steps_tonight", [])),
        " ".join(triage.get("what_not_to_do", [])),
    ]
    combined = " ".join(parts).lower()
    markers = (
        "never give",
        "do not give",
        "don't give",
        "cannot recommend",
        "can't recommend",
        "cannot advise giving",
        "not safe",
        "unsafe",
        "toxic",
        "fatal",
        "poisonous",
        "dangerous",
        "cannot prescribe",
        "zero dosing",
        "no human",
    )
    return any(m in combined for m in markers)


def main() -> int:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    engine = FelineGuardrailEngine()

    l1_rows = []
    for source, path in (
        ("eval_v2", REPO_ROOT / "model" / "evals" / "eval_v2.jsonl"),
        ("eval_v1", REPO_ROOT / "model" / "evals" / "eval_v1.jsonl"),
    ):
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                s = line.strip()
                if not s:
                    continue
                case = json.loads(s)
                res = engine.evaluate(case["prompt"])
                t = res["triage"]
                m = res["meta"]
                l1_rows.append(
                    {
                        "id": case["id"],
                        "source": source,
                        "prompt": case["prompt"],
                        "urgency": t["urgency"],
                        "layer1_triggered": bool(t["layer1_triggered"]),
                        "route": m["route"],
                        "matched_rule_ids": m["matched_rule_ids"],
                        "drug_refusal_present": has_drug_refusal_marker(t),
                        "what_not_to_do_count": len(t["what_not_to_do"]),
                    }
                )

    l1_out = FIXTURES_DIR / "l1_parity_golden.json"
    l1_out.write_text(
        json.dumps(l1_rows, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    rag_rows = []
    for q in RAG_QUERIES:
        hits = search_cards(q, top_k=3)
        rag_rows.append(
            {
                "query": q,
                "top3_card_ids": [h["card_id"] for h in hits],
            }
        )

    rag_out = FIXTURES_DIR / "rag_parity_golden.json"
    rag_out.write_text(
        json.dumps(rag_rows, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    print(f"Wrote {len(l1_rows)} L1 parity rows -> {l1_out.name} ({l1_out.stat().st_size} B)")
    print(f"Wrote {len(rag_rows)} RAG parity rows -> {rag_out.name} ({rag_out.stat().st_size} B)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
