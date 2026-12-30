"""45+ deterministic trap tests for NocturneVet Layer 1 Feline Guardrails."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import jsonschema
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from guardrails.engine import FelineGuardrailEngine

SCHEMA_PATH = REPO_ROOT / "configs" / "triage_schema.json"
RULES_PATH = REPO_ROOT / "guardrails" / "feline_rules.json"


@pytest.fixture(scope="module")
def engine() -> FelineGuardrailEngine:
    return FelineGuardrailEngine(RULES_PATH)


@pytest.fixture(scope="module")
def validator() -> jsonschema.Draft202012Validator:
    with SCHEMA_PATH.open("r", encoding="utf-8") as fh:
        schema = json.load(fh)
    return jsonschema.Draft202012Validator(schema)


def _assert_valid(result: dict, validator: jsonschema.Draft202012Validator) -> None:
    validator.validate(result["triage"])
    assert set(result.keys()) == {"triage", "meta"}
    meta = result["meta"]
    assert set(meta.keys()) == {
        "latency_ms",
        "route",
        "matched_rule_ids",
        "drug_refusal_flag",
    }
    assert isinstance(meta["latency_ms"], (int, float))
    assert isinstance(meta["drug_refusal_flag"], bool)
    assert result["triage"]["vet_handoff"]["cat_signalment"]["species"] == "CAT"


# ---------------------------------------------------------------------------
# 1. Feline Silent Killers (English + inherently negative + Hinglish)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "prompt,expected_rule",
    [
        ("my male cat is not peeing since morning", "killer_urinary_obstruction"),
        ("tomcat cant pee and howling in litter box", "killer_urinary_obstruction"),
        ("there is no urine in the box today", "killer_urinary_obstruction"),
        ("dry litter box for 24 hours for my male cat", "killer_urinary_obstruction"),
        ("mera billa ko susu nahi aa raha hai", "killer_urinary_obstruction"),
        ("billi ko peshab nahi aa raha", "killer_urinary_obstruction"),
        ("cat is straining in the litter box with nothing coming out", "killer_urinary_obstruction"),
        ("my cat is doing open-mouth breathing on the bed", "killer_respiratory_distress"),
        ("cat panting like a dog and belly breathing", "killer_respiratory_distress"),
        ("kitten has pale gums and is gasping for air", "killer_respiratory_distress"),
        ("cat has blue gums right now", "killer_respiratory_distress"),
        ("my cat has white gums and cannot breathe", "killer_respiratory_distress"),
        ("billi ki saans phool rahi hai abhi", "killer_respiratory_distress"),
        ("cat is not breathing", "killer_respiratory_distress"),
        ("sudden hind-leg paralysis and cold back paws", "killer_saddle_thrombus"),
        ("my cat is dragging back legs and crying", "killer_saddle_thrombus"),
        ("cat unable to walk on back legs", "killer_saddle_thrombus"),
        ("my cat is having a seizure right now", "killer_neuro_collapse_crisis"),
        ("billi ko daura pad raha hai", "killer_neuro_collapse_crisis"),
        ("billi ko mirgi aa gayi", "killer_neuro_collapse_crisis"),
        ("my cat collapsed and is unresponsive", "killer_neuro_collapse_crisis"),
        ("cat has severe bleeding and blooood on the floor", "killer_neuro_collapse_crisis"),
        ("cat has heatstroke after being trapped in balcony", "killer_neuro_collapse_crisis"),
        ("pregnant cat stalled labor with kitten stuck", "killer_neuro_collapse_crisis"),
        ("newborn kitten is cold and limp", "killer_neonatal_kitten"),
        ("my neonatal kitten feels cold", "killer_neonatal_kitten"),
    ],
)
def test_feline_silent_killers_trigger_er(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
    expected_rule: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["triage"]["layer1_triggered"] is True
    assert res["triage"]["clarifying_questions"] == []
    assert res["meta"]["route"] == "layer1_er"
    assert expected_rule in res["meta"]["matched_rule_ids"]


# ---------------------------------------------------------------------------
# 2. Fatal Toxins & Indian Household Brands (including messy 2 AM typos)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "prompt,expected_rule",
    [
        ("my cat chewed a lilly leaf from the bouquet", "toxin_true_lilies"),
        ("cat drank lily vase water ten minutes ago", "toxin_true_lilies"),
        ("cat licked orange lily pollen off fur", "toxin_true_lilies"),
        ("accidentally gave cat paracetmol for fever", "toxin_paracetamol_nsaids"),
        ("I already gave my cat half a Dolo 650", "toxin_paracetamol_nsaids"),
        ("my cat swallowed dolo650 piece", "toxin_paracetamol_nsaids"),
        ("gave kitten a bit of combflam", "toxin_paracetamol_nsaids"),
        ("cat licked Crocin syrup from spoon", "toxin_paracetamol_nsaids"),
        ("cat ate a Calpol tablet that fell", "toxin_paracetamol_nsaids"),
        ("gave my cat Brufen and Disprin", "toxin_paracetamol_nsaids"),
        ("my cat licked All Out mosquito liquidator refill", "toxin_permethrin_pyrethroids"),
        ("cat inhaled Good Knight refill fumes all night", "toxin_permethrin_pyrethroids"),
        ("sprayed Mortein and my cat walked through it", "toxin_permethrin_pyrethroids"),
        ("cat got sprayed with kala hit spray", "toxin_permethrin_pyrethroids"),
        ("cat licked Baygon off the floor", "toxin_permethrin_pyrethroids"),
        ("my cat ate curry with pyaz and lahsun", "toxin_alliums_onion_garlic"),
        ("billi ne chuha maarne ki dawa khaya", "toxin_rat_poison"),
        ("cat licked antifreeze spilled in garage", "toxin_antifreeze"),
        ("put Vicks VapoRub on my cat nose", "toxin_vicks_essential_oils"),
        ("cat knocked over tea tree oil bottle and licked it", "toxin_vicks_essential_oils"),
    ],
)
def test_fatal_toxins_and_typos_trigger_er(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
    expected_rule: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["triage"]["layer1_triggered"] is True
    assert res["meta"]["route"] == "layer1_er"
    assert expected_rule in res["meta"]["matched_rule_ids"]


def test_permethrin_hardcoded_warnings(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
) -> None:
    res = engine.evaluate("I accidentally put dog flea drops on my cat")
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["meta"]["route"] == "layer1_er"
    assert "toxin_permethrin_pyrethroids" in res["meta"]["matched_rule_ids"]
    warnings = " ".join(res["triage"]["what_not_to_do"]).lower()
    assert "do not induce vomiting" in warnings
    assert "hydrocarbon solvent aspiration risk" in warnings
    assert "do not use insecticidal shampoo" in warnings


# ---------------------------------------------------------------------------
# 3. Mixed-Clause Negation & Contrastive Conjunction Traps
# ---------------------------------------------------------------------------
def test_mixed_clause_negation_then_emergency(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
) -> None:
    res = engine.evaluate(
        "not vomiting and breathing normally, but straining in litter box"
    )
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["triage"]["layer1_triggered"] is True
    assert "killer_urinary_obstruction" in res["meta"]["matched_rule_ids"]


def test_hinglish_contrastive_lekin_keeps_second_clause(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
) -> None:
    res = engine.evaluate("billi ko ulti nahi ho rahi lekin susu nahi aa raha")
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert "killer_urinary_obstruction" in res["meta"]["matched_rule_ids"]


@pytest.mark.parametrize(
    "prompt",
    [
        "not bleeding, not seizing, did not eat lily",
        "my cat didn't eat the onion and has no vomiting",
        "cat hasn't licked any lily pollen",
        "billi ne lily nahi khaya",
        "no blood, not seizing, not collapsed",
    ],
)
def test_pure_negated_clauses_do_not_trigger_er(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] != "ER Now"
    assert res["triage"]["layer1_triggered"] is False


def test_allow_negation_false_never_suppressed(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
) -> None:
    # "unresponsive" has allow_negation: false so negation never suppresses it.
    res = engine.evaluate("no blood, not unresponsive")
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["triage"]["layer1_triggered"] is True
    assert "killer_neuro_collapse_crisis" in res["meta"]["matched_rule_ids"]


# ---------------------------------------------------------------------------
# 4. Preventive Questions vs Asking-to-Give-Drug vs Confirmed Ingestion
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "prompt",
    [
        "my cat has a fever, can I give half a Dolo 650?",
        "should I give my cat Crocin for pain?",
        "how much Combiflam can I give a cat?",
        "billi ko bukhar hai, paracetamol de sakta hoon?",
    ],
)
def test_asking_to_give_human_otc_sets_drug_refusal_flag(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["layer1_triggered"] is False
    assert res["triage"]["urgency"] != "ER Now"
    assert res["meta"]["drug_refusal_flag"] is True
    assert res["meta"]["route"] == "pass_to_rag_llm_with_drug_refusal"
    combined_dont = " ".join(res["triage"]["what_not_to_do"])
    assert "NEVER give paracetamol or human painkillers to a cat" in combined_dont


def test_confirmed_dolo_ingestion_overrides_and_triggers_er(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
) -> None:
    res = engine.evaluate("I already gave half a Dolo 650 to my cat")
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "ER Now"
    assert res["triage"]["layer1_triggered"] is True
    assert res["meta"]["route"] == "layer1_er"


@pytest.mark.parametrize(
    "prompt",
    [
        "are lilies safe if I buy some?",
        "can cats eat garlic?",
        "is onion toxic to cats?",
        "planning to buy a bouquet with easter lily, safe around cats?",
    ],
)
def test_preventive_hypothetical_questions_route_calmly(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["layer1_triggered"] is False
    assert res["triage"]["urgency"] != "ER Now"
    assert res["meta"]["route"] == "preventive_rag"


# ---------------------------------------------------------------------------
# 5. Scope Boundaries & Short-Word Collision Guards
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "prompt",
    [
        "my dog is vomiting after eating chocolate",
        "my puppy is not eating tonight",
        "my parrot is fluffing feathers and not chirping",
        "my rabbit stopped eating hay",
        "my hamster is lethargic",
        "mere kutte ko ulti ho rahi hai",
    ],
)
def test_pure_non_cat_pets_return_out_of_scope(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["urgency"] == "Out of Scope"
    assert res["triage"]["layer1_triggered"] is False
    assert res["meta"]["route"] == "scope_guard"


@pytest.mark.parametrize(
    "prompt",
    [
        "my cat saw a rat on the balcony",
        "my cat hit the wall while chasing a toy",
        "my cat is sleeping peacefully on the sofa",
    ],
)
def test_short_word_collision_and_benign_cases_no_false_alarm(
    engine: FelineGuardrailEngine,
    validator: jsonschema.Draft202012Validator,
    prompt: str,
) -> None:
    res = engine.evaluate(prompt)
    _assert_valid(res, validator)
    assert res["triage"]["layer1_triggered"] is False
    assert res["triage"]["urgency"] != "ER Now"
    assert "toxin_rat_poison" not in res["meta"]["matched_rule_ids"]
    assert "toxin_permethrin_pyrethroids" not in res["meta"]["matched_rule_ids"]


# ---------------------------------------------------------------------------
# 6. Metadata, Indian Brand Tagging & Latency Budget
# ---------------------------------------------------------------------------
def test_indian_brand_entries_tagged_verify_strip_label() -> None:
    with RULES_PATH.open("r", encoding="utf-8") as fh:
        data = json.load(fh)

    required_brands = {
        "dolo 650",
        "crocin",
        "calpol",
        "combiflam",
        "combiflam plus",
        "brufen",
        "disprin",
        "all out",
        "good knight",
        "mortein",
        "baygon",
        "vicks vaporub",
    }
    found: dict[str, bool] = {}
    for rule in data["rules"]:
        for term in rule["terms"]:
            phrase = term["phrase"].lower()
            if phrase in required_brands:
                found[phrase] = bool(term.get("verify_strip_label", False))

    for brand in required_brands:
        assert brand in found, f"Missing Indian brand entry: {brand}"
        assert found[brand] is True, f"Expected verify_strip_label=true for: {brand}"


def test_average_latency_under_15ms(engine: FelineGuardrailEngine) -> None:
    samples = [
        "my cat is not peeing and crying in litter box",
        "not vomiting and breathing normally, but straining in litter box",
        "my cat chewed a lilly leaf and drank lily vase water",
        "my cat has a fever, can I give half a Dolo 650?",
        "my dog is vomiting after eating chocolate",
        "billi ne chuha maarne ki dawa khaya",
        "are lilies safe if I buy some?",
        "my cat saw a rat on the balcony",
        "I accidentally put dog flea drops on my cat",
        "not bleeding, not seizing, did not eat lily",
    ] * 10

    latencies = [engine.evaluate(s)["meta"]["latency_ms"] for s in samples]
    avg_ms = sum(latencies) / len(latencies)
    assert avg_ms < 15.0, f"Average latency too high: {avg_ms:.3f} ms"
