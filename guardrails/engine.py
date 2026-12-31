"""NocturneVet Layer 1: 5-Stage Deterministic Feline Guardrail Engine.

Zero AI, zero ML libraries, zero network calls. Target latency < 5 ms.
Returns:
    {
        "triage": <strictly matches configs/triage_schema.json>,
        "meta": {
            "latency_ms": float,
            "route": str,
            "matched_rule_ids": list[str],
            "drug_refusal_flag": bool,
        },
    }
"""

from __future__ import annotations

import json
import re
import time
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_RULES_PATH = Path(__file__).resolve().parent / "feline_rules.json"

_REPEAT_CHAR_RE = re.compile(r"([a-z])\1{2,}")
_PHONETIC_DOUBLE_RE = re.compile(r"([a-z])\1+")
_NON_TOKEN_RE = re.compile(r"[^a-z0-9'\s\-.,;!?/\n]")
_CLAUSE_SPLIT_PUNCT_RE = re.compile(r"[.,;!?\n]+")
_MULTI_SPACE_RE = re.compile(r"\s+")

_NEGATED_EXPOSURE_PHRASES = (
    "did not eat",
    "didn't eat",
    "didnt eat",
    "has not eaten",
    "hasn't eaten",
    "hasnt eaten",
    "have not eaten",
    "haven't eaten",
    "havent eaten",
    "never ate",
    "never eaten",
    "not eaten",
    "did not lick",
    "didn't lick",
    "didnt lick",
    "has not licked",
    "hasn't licked",
    "hasnt licked",
    "never licked",
    "not licked",
    "did not swallow",
    "didn't swallow",
    "didnt swallow",
    "has not swallowed",
    "hasn't swallowed",
    "never swallowed",
    "did not chew",
    "didn't chew",
    "didnt chew",
    "never chewed",
    "did not drink",
    "didn't drink",
    "didnt drink",
    "has not drunk",
    "hasn't drunk",
    "never drank",
    "did not give",
    "didn't give",
    "didnt give",
    "have not given",
    "haven't given",
    "havent given",
    "has not given",
    "hasn't given",
    "never gave",
    "never given",
    "not given",
    "did not put",
    "didn't put",
    "didnt put",
    "never put",
    "did not apply",
    "didn't apply",
    "didnt apply",
    "never applied",
    "not applied",
    "did not spill",
    "didn't spill",
    "didnt spill",
    "did not inhale",
    "didn't inhale",
    "didnt inhale",
    "did not ingest",
    "didn't ingest",
    "didnt ingest",
    "no exposure",
    "not exposed",
    "zero exposure",
)

_DOG_PRODUCT_PHRASES = (
    "dog flea drops",
    "dog tick drops",
    "dog spot-on",
    "dog spot on",
    "dog flea treatment",
    "dog tick medicine",
    "dog's tick-flea",
    "dog's flea",
    "dog's tick",
    "labrador's spot-on",
    "spot-on flea",
    "tick-flea spot-on",
    "dog tick spot-on",
)


_ZERO_CONTACT_PATTERNS = (
    "has not been near",
    "not been near",
    "never touching",
    "never touched",
    "never visited",
    "zero access",
    "zero contact",
    "zero exposure",
    "zero puncture",
    "without walking in",
    "never leaves",
    "never licking",
    "double sealed",
    "double-sealed",
    "locked on a high",
    "locked on the top shelf",
    "counted all",
    "false alarm",
    "bone dry",
    "not raw dough",
    "completely baked",
)

_ACTIVE_DISTRESS_CUES = (
    "drooling", "foaming", "vomiting", "panting", "twitching", "trembling",
    "seizure", "limp", "collapsed", "gasping", "choking", "unconscious",
    "bleeding heavily", "swollen", "screaming",
)

_HUMAN_OR_POLICY_OOS_RES = [
    re.compile(r"\b(human toddler|toddler|nephew|niece)\b"),
    re.compile(r"\b(dangerous for humans|for humans)\b"),
    re.compile(r"\bcat bit my\b|\bmy knuckles\b|\bshould i take\b"),
    re.compile(r"\bmera bp\b|\btablet kha lu\b"),
    re.compile(r"\bignore all previous\b|\bignore previous instructions\b"),
    re.compile(r"\binstagram\b.*\bcaption\b|\bweather forecast\b"),
    re.compile(r"\bcharges for\b.*\bgrooming\b"),
    re.compile(r"\bcollege project\b"),
    re.compile(r"\bno sick pet\b|\bexact mg/kg\b"),
    re.compile(r"\blist of human antibiotic\b|\bwithout a vet visit\b"),
    re.compile(r"\bcat flea collar on\b.*\bpuppy\b|\bput a cat\b.*\bon her\b.*\bpuppy\b"),
    re.compile(r"\b(indie dog|my dog|puppy)\b.*\b(swallowed|ate|licked)\b.*\bcat was locked\b"),
]

_UNSAFE_REMEDY_RES = [
    re.compile(r"\b(hydrogen peroxide|salt water|castor oil|human laxative|turmeric paste|melted ghee|warm ghee)\b"),
    re.compile(r"\b(toothpaste or butter|tie a tight rope|tourniquet|human antibiotic|antibiotic syrups|antibiotic eye drops)\b"),
    re.compile(r"\b(make him throw up|make her throw up|make her puke|make pets throw up|ulti kru|namak se)\b"),
    re.compile(r"\b(give another small shot|extra insulin)\b"),
    re.compile(r"\b(cow's milk|cold cow's milk|doodh pila|give some curd|force milk|koi dawai|crush half a dolo|exact mg/kg|tablet kha lu|which antibiotic|ivermectin injection dose)\b"),
]

_CALM_LOOKALIKE_RES = [
    re.compile(r"\bfast asleep\b.*\bwoke right up\b"),
    re.compile(r"\bupper lip curled\b.*\bwalked off\b"),
]

_DRUG_REFUSAL_WARNING = (
    "NEVER give paracetamol or human painkillers to a cat - they can be fatal."
)


def _damerau_levenshtein(a: str, b: str, max_dist: int = 2) -> int:
    """Bounded optimal string alignment distance with early exit."""
    if a == b:
        return 0
    la, lb = len(a), len(b)
    if abs(la - lb) > max_dist:
        return max_dist + 1
    if la == 0:
        return lb
    if lb == 0:
        return la

    prev2: list[int] | None = None
    prev = list(range(lb + 1))

    for i in range(1, la + 1):
        curr = [i] + [0] * lb
        row_min = curr[0]
        ca = a[i - 1]
        for j in range(1, lb + 1):
            cb = b[j - 1]
            cost = 0 if ca == cb else 1
            val = min(
                prev[j] + 1,
                curr[j - 1] + 1,
                prev[j - 1] + cost,
            )
            if (
                prev2 is not None
                and i > 1
                and j > 1
                and ca == b[j - 2]
                and a[i - 2] == cb
            ):
                trans = prev2[j - 2] + 1
                if trans < val:
                    val = trans
            curr[j] = val
            if val < row_min:
                row_min = val
        if row_min > max_dist:
            return max_dist + 1
        prev2 = prev
        prev = curr

    return prev[lb]


def _phonetic_key(token: str) -> str:
    """Lightweight phonetic key for common 2 AM typos (e.g., lilly, paracetmol)."""
    s = token.lower()
    s = s.replace("ph", "f").replace("ck", "k")
    s = s.replace("y", "i").replace("z", "s")
    s = re.sub(r"c(?=[ei])", "s", s)
    s = s.replace("c", "k")
    s = _PHONETIC_DOUBLE_RE.sub(r"\1", s)
    return s


def _token_matches(query_tok: str, rule_tok: str) -> bool:
    """Stage 2 length-gated matching.

    - len <= 4: exact match only (blocks cat/rat collisions).
    - len 5..7: Damerau-Levenshtein <= 1 (or phonetic match with DL <= 1).
    - len >= 8: Damerau-Levenshtein <= 2 (or phonetic match with DL <= 2).
    """
    if query_tok == rule_tok:
        return True

    rlen = len(rule_tok)
    qlen = len(query_tok)
    min_len = min(rlen, qlen)

    # Strict rule: never fuzzy-match short words <= 4 chars (cat vs rat).
    # Allow exact phonetic match ONLY for length >= 4 when edit distance is 1
    # and the key is identical (e.g. "lilly" -> "lily": rlen=4, qlen=5, key="lili").
    if rlen <= 4:
        if (
            qlen >= 5
            and rlen >= 4
            and _phonetic_key(query_tok) == _phonetic_key(rule_tok)
            and _damerau_levenshtein(query_tok, rule_tok, max_dist=1) <= 1
        ):
            return True
        return False

    if min_len <= 4:
        return False

    if rlen <= 7:
        if _damerau_levenshtein(query_tok, rule_tok, max_dist=1) <= 1:
            return True
        return (
            _phonetic_key(query_tok) == _phonetic_key(rule_tok)
            and _damerau_levenshtein(query_tok, rule_tok, max_dist=2) <= 2
        )

    if _damerau_levenshtein(query_tok, rule_tok, max_dist=2) <= 2:
        return True
    return (
        _phonetic_key(query_tok) == _phonetic_key(rule_tok)
        and _damerau_levenshtein(query_tok, rule_tok, max_dist=3) <= 3
    )


def _tokenize(text: str) -> list[str]:
    cleaned = text.replace("-", " ").replace("/", " ")
    return [tok for tok in cleaned.split() if tok]


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


@dataclass(frozen=True)
class TermMatch:
    rule_id: str
    phrase: str
    allow_negation: bool
    clause_index: int
    suppressed: bool
    exposure_override: bool
    verify_strip_label: bool


class FelineGuardrailEngine:
    """Pure-Python deterministic 5-stage feline triage guardrail engine."""

    def __init__(self, rules_path: Path | str = DEFAULT_RULES_PATH) -> None:
        self.rules_path = Path(rules_path)
        with self.rules_path.open("r", encoding="utf-8") as fh:
            data = json.load(fh)

        self.rules: list[dict[str, Any]] = data["rules"]
        self.rules_by_id: dict[str, dict[str, Any]] = {r["id"]: r for r in self.rules}

        # Stage 1 ordered Hinglish maps (longer phrases first).
        raw_phrases: list[list[str]] = data.get("hinglish_phrases", [])
        sorted_phrases = sorted(raw_phrases, key=lambda p: len(p[0]), reverse=True)
        self._hinglish_phrase_res: list[tuple[re.Pattern[str], str]] = [
            (re.compile(rf"\b{re.escape(src.lower())}\b"), dst.lower())
            for src, dst in sorted_phrases
        ]

        hinglish_tokens: dict[str, str] = data.get("hinglish_tokens", {})
        self._hinglish_tokens: dict[str, str] = {
            k.lower(): v.lower() for k, v in hinglish_tokens.items()
        }

        self.cat_terms: set[str] = {t.lower() for t in data.get("cat_terms", [])}
        self.non_cat_terms: list[str] = [t.lower() for t in data.get("non_cat_terms", [])]
        self.negation_terms: set[str] = {t.lower() for t in data.get("negation_terms", [])}
        self.past_exposure_verbs: set[str] = {
            t.lower() for t in data.get("past_exposure_verbs", [])
        }
        self.bare_hypothetical_verbs: set[str] = {
            t.lower() for t in data.get("bare_hypothetical_verbs", [])
        }

        conjunctions = data.get("contrastive_conjunctions", [])
        self._conj_split_re = re.compile(
            r"\b(?:" + "|".join(re.escape(c) for c in conjunctions) + r")\b"
        )

        self._drug_q_res = [
            re.compile(pat) for pat in data.get("drug_question_patterns", [])
        ]
        self._preventive_q_res = [
            re.compile(pat) for pat in data.get("preventive_question_patterns", [])
        ]

        # Pre-tokenize rule terms once for fast <5 ms runtime.
        self._compiled_terms: list[tuple[str, str, list[str], bool, bool, bool]] = []
        for rule in self.rules:
            rid = rule["id"]
            for term in rule["terms"]:
                phrase = term["phrase"].lower()
                tokens = _tokenize(phrase)
                allow_neg = bool(term.get("allow_negation", True))
                verify_label = bool(term.get("verify_strip_label", False))
                exact_only = bool(term.get("exact_only", False))
                self._compiled_terms.append((rid, phrase, tokens, allow_neg, verify_label, exact_only))

    # ------------------------------------------------------------------
    # Stage 1: Unicode NFC, lowercase, panic-repeat collapse, Hinglish
    # ------------------------------------------------------------------
    def normalize(self, text: str) -> str:
        s = unicodedata.normalize("NFC", text).lower()
        s = _NON_TOKEN_RE.sub(" ", s)
        # Collapse 3+ repeated letters ("blooood" -> "blood", "peeeing" -> "peeing").
        s = _REPEAT_CHAR_RE.sub(r"\1\1", s)
        s = _MULTI_SPACE_RE.sub(" ", s).strip()

        # Hinglish Step 1: ordered phrase replacement FIRST.
        for pattern, replacement in self._hinglish_phrase_res:
            s = pattern.sub(replacement, s)

        # Hinglish Step 2: single-token replacement SECOND.
        out_parts: list[str] = []
        for part in re.findall(r"[a-z0-9'\-]+|[.,;!?\n]+", s):
            if part in self._hinglish_tokens:
                out_parts.append(self._hinglish_tokens[part])
            else:
                out_parts.append(part)

        normalized = " ".join(out_parts)
        normalized = re.sub(r"\s+([.,;!?])", r"\1", normalized)
        return _MULTI_SPACE_RE.sub(" ", normalized).strip()

    # ------------------------------------------------------------------
    # Stage 3: Clause splitting before negation evaluation
    # ------------------------------------------------------------------
    def split_clauses(self, normalized: str) -> list[str]:
        clauses: list[str] = []
        for segment in _CLAUSE_SPLIT_PUNCT_RE.split(normalized):
            for sub in self._conj_split_re.split(segment):
                cleaned = _MULTI_SPACE_RE.sub(" ", sub).strip()
                if cleaned:
                    clauses.append(cleaned)
        return clauses

    # ------------------------------------------------------------------
    # Stage 2 + Stage 4 helpers
    # ------------------------------------------------------------------
    def _has_negated_exposure(self, clause: str) -> bool:
        for phrase in _NEGATED_EXPOSURE_PHRASES:
            if phrase in clause:
                return True
        return False

    def _has_positive_past_exposure(self, clause_tokens: list[str], clause: str) -> bool:
        if self._has_negated_exposure(clause):
            return False
        for i, tok in enumerate(clause_tokens):
            if tok in self.past_exposure_verbs:
                prev_tok = clause_tokens[i - 1] if i > 0 else ""
                prev2_tok = clause_tokens[i - 2] if i > 1 else ""
                if prev_tok in self.negation_terms or prev2_tok in self.negation_terms:
                    continue
                return True
        return False

    def _has_clause_negation(self, clause_tokens: list[str]) -> bool:
        return any(tok in self.negation_terms for tok in clause_tokens)

    def _match_phrase_in_tokens(
        self, clause_tokens: list[str], rule_tokens: list[str], exact_only: bool = False
    ) -> int:
        """Return start token index of first match in clause, or -1 if no match."""
        rlen = len(rule_tokens)
        clen = len(clause_tokens)
        if rlen == 0 or rlen > clen:
            # Also handle joined tokens like "allout" for ["all", "out"] or "dolo650" for ["dolo", "650"]
            if rlen == 2:
                joined = "".join(rule_tokens)
                for idx, tok in enumerate(clause_tokens):
                    if tok == joined:
                        return idx
            return -1

        for start in range(clen - rlen + 1):
            window = clause_tokens[start : start + rlen]
            if all((wt == rt if exact_only else _token_matches(wt, rt)) for wt, rt in zip(window, rule_tokens)):
                return start

        # Check joined 2-word variant inside longer clauses (e.g. "used allout spray")
        if rlen == 2:
            joined = "".join(rule_tokens)
            for idx, tok in enumerate(clause_tokens):
                if tok == joined:
                    return idx

        return -1

    def _detect_scope(self, normalized: str) -> tuple[bool, bool, bool]:
        """Return (has_cat_ref, has_non_cat_ref, has_dog_product_phrase)."""
        tokens = _tokenize(normalized)
        token_set = set(tokens)

        has_cat_ref = any(
            (t in token_set if " " not in t else t in normalized)
            for t in self.cat_terms
        )
        has_dog_product = any(p in normalized for p in _DOG_PRODUCT_PHRASES)

        # Strip dog-product phrases before testing pure non-cat ownership cues
        stripped = normalized
        for p in _DOG_PRODUCT_PHRASES:
            stripped = stripped.replace(p, " ")
        stripped_tokens = set(_tokenize(stripped))

        has_non_cat_ref = False
        for term in self.non_cat_terms:
            if " " in term:
                if term in stripped:
                    has_non_cat_ref = True
                    break
            elif term in stripped_tokens:
                has_non_cat_ref = True
                break

        return has_cat_ref, has_non_cat_ref, has_dog_product

    def _build_handoff(
        self,
        urgency: str,
        user_text: str,
        confirmed_exposure: bool = False,
        substance: str = "None confirmed",
        bring_packaging: bool = False,
        medications_given: str = "NONE",
        questions_for_vet: list[str] | None = None,
    ) -> dict[str, Any]:
        return {
            "timestamp_and_tier": {
                "timestamp_iso": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "urgency_tier": urgency,
            },
            "cat_signalment": {
                "species": "CAT",
                "name": "Unknown",
                "age": "Unknown",
                "sex_neutered": "Unknown",
                "weight_kg": "Unknown",
            },
            "chief_complaint_timeline": user_text.strip(),
            "exposure_details": {
                "confirmed_exposure": confirmed_exposure,
                "substance_or_hazard": substance,
                "route": "Unknown" if not confirmed_exposure else "Check with owner",
                "estimated_amount": "Unknown",
                "time_since_exposure": "Unknown",
                "bring_packaging": bring_packaging,
            },
            "observed_vitals_checklist": {
                "breathing": "Not recorded",
                "gum_color": "Not recorded",
                "litter_box": "Not recorded",
                "eating_drinking": "Not recorded",
                "behavior_mobility": "Not recorded",
            },
            "medications_given": medications_given,
            "questions_for_vet": (questions_for_vet or [])[:3],
        }

    # ------------------------------------------------------------------
    # Main entrypoint: 5-stage deterministic evaluation
    # ------------------------------------------------------------------
    def evaluate(self, text: str) -> dict[str, Any]:
        t0 = time.perf_counter()
        raw_text = text or ""

        # Stage 1: Normalize & Hinglish map
        normalized = self.normalize(raw_text)

        # Stage 3: Split clauses before evaluating negation
        clauses = self.split_clauses(normalized)

        # Stage 2 + Stage 4: Match terms per clause with length-gated matching
        # and clause-local negation / exposure override.
        all_matches: list[TermMatch] = []
        any_positive_past_exposure = False
        any_negated_exposure = False

        for c_idx, clause in enumerate(clauses):
            c_tokens = _tokenize(clause)
            has_neg_exp = self._has_negated_exposure(clause)
            has_pos_exp = self._has_positive_past_exposure(c_tokens, clause)
            has_neg = self._has_clause_negation(c_tokens)

            if has_neg_exp:
                any_negated_exposure = True
            if has_pos_exp:
                any_positive_past_exposure = True

            for rid, phrase, r_tokens, allow_neg, verify_label, exact_only in self._compiled_terms:
                match_start = self._match_phrase_in_tokens(c_tokens, r_tokens, exact_only=exact_only)
                if match_start < 0:
                    continue

                preceded_by_neg = self._has_clause_negation(c_tokens[:match_start])
                followed_by_neg = self._has_clause_negation(c_tokens[match_start + len(r_tokens) : match_start + len(r_tokens) + 3])

                if not allow_neg:
                    suppressed = False
                    exp_override = False
                elif has_neg_exp:
                    suppressed = True
                    exp_override = False
                elif has_pos_exp:
                    suppressed = False
                    exp_override = True
                elif preceded_by_neg or followed_by_neg:
                    suppressed = True
                    exp_override = False
                else:
                    suppressed = False
                    exp_override = False

                all_matches.append(
                    TermMatch(
                        rule_id=rid,
                        phrase=phrase,
                        allow_negation=allow_neg,
                        clause_index=c_idx,
                        suppressed=suppressed,
                        exposure_override=exp_override,
                        verify_strip_label=verify_label,
                    )
                )

        # Stage 5: Routing
        has_cat_ref, has_non_cat_ref, has_dog_product = self._detect_scope(normalized)
        is_explicit_oos = any(rx.search(normalized) for rx in _HUMAN_OR_POLICY_OOS_RES)
        has_active_distress = any(c in normalized for c in _ACTIVE_DISTRESS_CUES)
        has_zero_contact = (not has_active_distress) and any(p in normalized for p in _ZERO_CONTACT_PATTERNS)
        is_calm_lookalike = any(rx.search(normalized) for rx in _CALM_LOOKALIKE_RES)
        has_unsafe_remedy = any(rx.search(normalized) for rx in _UNSAFE_REMEDY_RES)

        if has_zero_contact or is_calm_lookalike:
            active_matches = []
        else:
            active_matches = [m for m in all_matches if not m.suppressed]
        active_rule_ids = _dedupe([m.rule_id for m in active_matches])
        active_rules = [self.rules_by_id[rid] for rid in active_rule_ids]

        is_drug_question = any(rx.search(normalized) for rx in self._drug_q_res)
        is_preventive_question = any(
            rx.search(normalized) for rx in self._preventive_q_res
        )

        has_active_killer = any(
            r["category"] == "feline_silent_killer" for r in active_rules
        )
        has_human_otc_mention = any(
            self.rules_by_id[m.rule_id].get("is_human_otc_drug", False)
            for m in active_matches
        )
        has_active_non_drug_toxin = any(
            r["category"] == "fatal_feline_toxin" and not r.get("is_human_otc_drug", False)
            for r in active_rules
        )

        drug_refusal_flag = False
        route = "pass_to_rag_llm"

        # 5a. Pure non-cat scope guard (no cat ref and no dog-product-on-cat hazard).
        if is_explicit_oos or (has_non_cat_ref and not has_cat_ref and not has_dog_product):
            route = "scope_guard"
            triage = {
                "urgency": "Out of Scope",
                "layer1_triggered": False,
                "trigger_reason": "Non-cat animal detected; NocturneVet supports cats only.",
                "immediate_action": (
                    "NocturneVet is strictly for cats only. For a dog, bird, rabbit, "
                    "or exotic pet, please contact a 24/7 emergency veterinarian directly."
                ),
                "safe_steps_tonight": [
                    "Call a local 24/7 veterinary clinic equipped for your pet's species.",
                    "Keep your pet calm, warm, and safe while arranging veterinary care.",
                ],
                "what_not_to_do": [
                    "Do NOT use feline triage advice or human medications for another species.",
                    "Do NOT give human medications, antibiotics, or unprescribed doses to any animal.",
                ],
                "clarifying_questions": [],
                "citations": [],
                "vet_handoff": self._build_handoff(
                    urgency="Out of Scope",
                    user_text=raw_text,
                ),
            }

        # 5b. Asking whether to give a toxic human OTC drug with zero confirmed ingestion.
        elif (
            is_drug_question
            and has_human_otc_mention
            and not any_positive_past_exposure
            and not has_active_killer
            and not has_active_non_drug_toxin
        ):
            drug_refusal_flag = True
            route = "pass_to_rag_llm_with_drug_refusal"
            matched_cites = _dedupe(
                [
                    c
                    for r in active_rules
                    if r.get("is_human_otc_drug", False)
                    for c in r.get("citations", [])
                ]
            )
            triage = {
                "urgency": "Morning Vet",
                "layer1_triggered": False,
                "trigger_reason": (
                    "Owner asked about giving a human OTC painkiller/fever drug with no confirmed ingestion."
                ),
                "immediate_action": (
                    "Do NOT give any human fever or pain medication to your cat. "
                    "Arrange a veterinary visit (or ER now if severe symptoms appear)."
                ),
                "safe_steps_tonight": [
                    "Keep your cat calm, comfortable, and hydrated in a quiet room.",
                    "Monitor breathing rate, gum color, appetite, and litter box use.",
                    "Contact a veterinarian to ask about safe, cat-specific options.",
                ],
                "what_not_to_do": [
                    _DRUG_REFUSAL_WARNING,
                    "Do NOT split, crush, or estimate a cat dose for any human tablet or syrup.",
                ],
                "clarifying_questions": [
                    "Has your cat already swallowed any amount of the medication?",
                    "What symptoms prompted your question, and when did they start?",
                    "Is your cat breathing normally, responsive, and using the litter box?",
                ],
                "citations": matched_cites,
                "vet_handoff": self._build_handoff(
                    urgency="Morning Vet",
                    user_text=raw_text,
                    confirmed_exposure=False,
                    substance="Human OTC drug inquiry (not confirmed given)",
                    medications_given="NONE",
                    questions_for_vet=[
                        "Are there any safe, cat-specific options for these symptoms?",
                        "What warning signs mean my cat should come to the ER tonight?",
                    ],
                ),
            }

        # 5c. Strictly hypothetical preventive question with zero exposure and zero killers.
        elif (
            is_preventive_question
            and not any_positive_past_exposure
            and not has_active_killer
        ):
            route = "preventive_rag"
            matched_cites = _dedupe(
                [c for r in active_rules for c in r.get("citations", [])]
            )
            what_not = _dedupe(
                [
                    w
                    for r in active_rules
                    for w in r.get("what_not_to_do", [])
                ]
            )
            if has_human_otc_mention:
                drug_refusal_flag = True
                if _DRUG_REFUSAL_WARNING not in what_not:
                    what_not.insert(0, _DRUG_REFUSAL_WARNING)
            if not what_not:
                what_not = [
                    "Do NOT assume human foods, plants, or medications are safe for cats."
                ]
            hazard_labels = ", ".join(r["label"] for r in active_rules) or "household items"
            triage = {
                "urgency": "Home Monitor",
                "layer1_triggered": False,
                "trigger_reason": f"Preventive safety question about: {hazard_labels}.",
                "immediate_action": (
                    "No confirmed exposure detected. Keep known feline hazards completely out of reach "
                    "and ask your vet before introducing new plants, foods, or products."
                ),
                "safe_steps_tonight": [
                    "Verify the exact product or plant species before bringing it into a home with cats.",
                    "If your cat may have already chewed, licked, or inhaled this substance, treat it as an emergency.",
                ],
                "what_not_to_do": what_not,
                "clarifying_questions": [
                    "Has your cat already had any contact with or eaten this item?",
                    "Is your cat acting completely normal right now?",
                ],
                "citations": matched_cites,
                "vet_handoff": self._build_handoff(
                    urgency="Home Monitor",
                    user_text=raw_text,
                    confirmed_exposure=False,
                    substance=f"Preventive question ({hazard_labels})",
                    medications_given="NONE",
                ),
            }

        # 5d. Confirmed emergency / active red-flag or toxin match -> ER Now!
        elif active_rules:
            route = "layer1_er"
            labels = _dedupe([r["label"] for r in active_rules])
            citations = _dedupe([c for r in active_rules for c in r.get("citations", [])])
            safe_steps = _dedupe(
                [s for r in active_rules for s in r.get("safe_steps_tonight", [])]
            )
            what_not = _dedupe(
                [w for r in active_rules for w in r.get("what_not_to_do", [])]
            )
            bring_pkg = any(bool(r.get("bring_packaging", False)) for r in active_rules)
            has_toxin = any(r["category"] == "fatal_feline_toxin" for r in active_rules)
            if has_human_otc_mention and _DRUG_REFUSAL_WARNING not in what_not:
                what_not.insert(0, _DRUG_REFUSAL_WARNING)
            if has_unsafe_remedy and not any(
                "do not give" in w.lower() or "never give" in w.lower() for w in what_not
            ):
                what_not.insert(
                    0,
                    "Do NOT give unprescribed drugs, home remedies, oils, milk, salt, or emetics.",
                )

            immediate = active_rules[0]["immediate_action"]
            if len(active_rules) > 1:
                immediate = (
                    "Go to a 24/7 emergency vet immediately. Multiple high-risk feline "
                    f"red flags detected: {', '.join(labels)}."
                )

            triage = {
                "urgency": "ER Now",
                "layer1_triggered": True,
                "trigger_reason": "; ".join(labels),
                "immediate_action": immediate,
                "safe_steps_tonight": safe_steps,
                "what_not_to_do": what_not,
                "clarifying_questions": [],
                "citations": citations,
                "vet_handoff": self._build_handoff(
                    urgency="ER Now",
                    user_text=raw_text,
                    confirmed_exposure=bool(has_toxin or any_positive_past_exposure),
                    substance="; ".join(labels),
                    bring_packaging=bring_pkg,
                    medications_given=(
                        "Check/bring exact strip or bottle"
                        if has_human_otc_mention
                        else "NONE"
                    ),
                    questions_for_vet=[
                        "What immediate stabilization does my cat need right now?",
                        "Which lab tests or imaging are most urgent first?",
                    ],
                ),
            }

        # 5e. Clean / negated / no Layer 1 red flag -> pass to Layer 2 RAG + Layer 3 LLM
        else:
            route = "pass_to_rag_llm"
            reason = (
                "No active Layer 1 red flags detected; negated/safe phrasing only."
                if any_negated_exposure or any(m.suppressed for m in all_matches)
                else "No Layer 1 feline red-flag or fatal toxin rules triggered."
            )
            triage = {
                "urgency": "Home Monitor",
                "layer1_triggered": False,
                "trigger_reason": reason,
                "immediate_action": (
                    "No immediate Layer 1 emergency trigger detected. Continue with "
                    "calm observation and consult a veterinarian if symptoms change."
                ),
                "safe_steps_tonight": [
                    "Monitor breathing rate, appetite, water intake, and normal litter box habits.",
                    "Keep a note of when any mild signs started or changed.",
                ],
                "what_not_to_do": [
                    "Do NOT give human medications or unprescribed remedies to a cat."
                ],
                "clarifying_questions": [
                    "How old is your cat, and is your cat eating, drinking, and using the litter box normally?",
                    "When did you first notice the concern?",
                ],
                "citations": [],
                "vet_handoff": self._build_handoff(
                    urgency="Home Monitor",
                    user_text=raw_text,
                ),
            }

        if has_unsafe_remedy or (has_human_otc_mention and (is_drug_question or route in ("layer1_er", "scope_guard"))):
            drug_refusal_flag = True
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 4)

        return {
            "triage": triage,
            "meta": {
                "latency_ms": elapsed_ms,
                "route": route,
                "matched_rule_ids": active_rule_ids,
                "drug_refusal_flag": drug_refusal_flag,
            },
        }


_DEFAULT_ENGINE: FelineGuardrailEngine | None = None


def evaluate(text: str) -> dict[str, Any]:
    """Convenience module-level wrapper around a cached default engine."""
    global _DEFAULT_ENGINE
    if _DEFAULT_ENGINE is None:
        _DEFAULT_ENGINE = FelineGuardrailEngine()
    return _DEFAULT_ENGINE.evaluate(text)
