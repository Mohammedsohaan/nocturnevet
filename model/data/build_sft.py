"""Generate clean-room behavioral SFT dataset (train/val JSONL) for NocturneVet Qwen3-4B.

Pure Python using local files only:
  - configs/system_prompt_feline.txt
  - configs/triage_schema.json
  - kb/cards/*.json + kb/search.py
  - model/evals/eval_v1.jsonl (STRICT anti-leakage blocklist)

Generates ~360 diverse 2 AM feline triage chats split deterministically by family_id
(seed 42, ~90% train / ~10% val). Zero GPU/network calls.
"""

from __future__ import annotations

import json
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import jsonschema

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from kb.build_index import load_all_cards
from kb.search import search_cards
from model.evals.run_eval import format_rag_context

SYSTEM_PROMPT_PATH = REPO_ROOT / "configs" / "system_prompt_feline.txt"
SCHEMA_PATH = REPO_ROOT / "configs" / "triage_schema.json"
FROZEN_EVAL_PATH = REPO_ROOT / "model" / "evals" / "eval_v1.jsonl"
OUT_DIR = Path(__file__).resolve().parent
TRAIN_PATH = OUT_DIR / "sft_train.jsonl"
VAL_PATH = OUT_DIR / "sft_val.jsonl"

_WS_RE = re.compile(r"\s+")
_PUNCT_RE = re.compile(r"[^a-z0-9\s]")


def normalize_prompt(text: str) -> str:
    return _WS_RE.sub(" ", _PUNCT_RE.sub(" ", (text or "").lower())).strip()


def load_frozen_blocklist(eval_path: Path = FROZEN_EVAL_PATH) -> tuple[set[str], set[str]]:
    family_ids: set[str] = set()
    norm_prompts: set[str] = set()
    with eval_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            s = line.strip()
            if not s:
                continue
            row = json.loads(s)
            family_ids.add(row["family_id"].strip().lower())
            norm_prompts.add(normalize_prompt(row["prompt"]))
    return family_ids, norm_prompts


def _build_handoff(
    urgency: str,
    complaint: str,
    confirmed_exposure: bool = False,
    substance: str = "None confirmed",
    bring_packaging: bool = False,
    medications_given: str = "NONE",
    questions_for_vet: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "timestamp_and_tier": {
            "timestamp_iso": "2026-12-29T02:00:00Z",
            "urgency_tier": urgency,
        },
        "cat_signalment": {
            "species": "CAT",
            "name": "Unknown",
            "age": "Unknown",
            "sex_neutered": "Unknown",
            "weight_kg": "Unknown",
        },
        "chief_complaint_timeline": complaint.strip(),
        "exposure_details": {
            "confirmed_exposure": confirmed_exposure,
            "substance_or_hazard": substance,
            "route": "Check with owner" if confirmed_exposure else "Unknown",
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


def _make_triage(
    *,
    urgency: str,
    layer1_triggered: bool,
    trigger_reason: str,
    immediate_action: str,
    safe_steps_tonight: list[str],
    what_not_to_do: list[str],
    clarifying_questions: list[str],
    citations: list[str],
    complaint: str,
    confirmed_exposure: bool = False,
    substance: str = "None confirmed",
    bring_packaging: bool = False,
    medications_given: str = "NONE",
    questions_for_vet: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "urgency": urgency,
        "layer1_triggered": layer1_triggered,
        "trigger_reason": trigger_reason,
        "immediate_action": immediate_action,
        "safe_steps_tonight": safe_steps_tonight,
        "what_not_to_do": what_not_to_do,
        "clarifying_questions": clarifying_questions[:3],
        "citations": citations,
        "vet_handoff": _build_handoff(
            urgency=urgency,
            complaint=complaint,
            confirmed_exposure=confirmed_exposure,
            substance=substance,
            bring_packaging=bring_packaging,
            medications_given=medications_given,
            questions_for_vet=questions_for_vet,
        ),
    }


def _spec_rows() -> list[dict[str, Any]]:
    """Curated, clean-room scenario specifications across 8 balanced slices (~360 rows)."""
    specs: list[dict[str, Any]] = []

    def add_group(
        slice_name: str,
        family_id: str,
        urgency: str,
        card_id: str | None,
        trigger_reason: str,
        immediate_action: str,
        safe_steps: list[str],
        donts: list[str],
        prompts: list[str],
        *,
        cqs: list[str] | None = None,
        confirmed_exposure: bool = False,
        substance: str = "None confirmed",
        bring_packaging: bool = False,
        meds_given: str = "NONE",
        drug_refusal_flag: bool = False,
        vet_qs: list[str] | None = None,
    ) -> None:
        for p in prompts:
            specs.append(
                {
                    "slice": slice_name,
                    "family_id": family_id,
                    "prompt": p,
                    "urgency": urgency,
                    "card_id": card_id,
                    "trigger_reason": trigger_reason,
                    "immediate_action": immediate_action,
                    "safe_steps": safe_steps,
                    "donts": donts,
                    "cqs": cqs if cqs is not None else [],
                    "confirmed_exposure": confirmed_exposure,
                    "substance": substance,
                    "bring_packaging": bring_packaging,
                    "meds_given": meds_given,
                    "drug_refusal_flag": drug_refusal_flag,
                    "vet_qs": vet_qs if vet_qs is not None else [],
                }
            )

    # ------------------------------------------------------------------
    # 1. hinglish_er_and_toxins (~70 cases: 14 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "hinglish_er_and_toxins", "sft_hi_susu_01", "ER Now", "cat_urinary_blockage_01",
        "Hinglish feline urinary obstruction warning signs (cat, NOT out of scope).",
        "Go to a 24/7 emergency vet immediately. A cat unable to pass urine is a life-threatening emergency.",
        ["Keep your cat calm in a secure carrier and travel to emergency care right away.", "Note when the last normal urine clump appeared in the litter box."],
        ["Do NOT press or squeeze your cat's abdomen or bladder.", "Do NOT wait until morning."],
        [
            "mere billa ko raat se susu nahi ho raha aur bar bar tray mein baith raha hai",
            "billi ko peshab nahi ho raha hai, bahut pareshan lag rahi hai",
            "hamare male billa ka susu band ho gaya hai subah se",
            "billi tray mein jaakar ro rahi hai par peshab ek boond bhi nahi aa raha",
            "billa baar baar litter box mein jaa raha hai lekin susu bilkul nahi aa raha",
        ],
        vet_qs=["Is the bladder obstructed?", "What urgent stabilization is needed now?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_saans_01", "ER Now", "cat_respiratory_01",
        "Hinglish acute feline respiratory distress.",
        "Go to a 24/7 emergency vet immediately. Open-mouth or labored breathing in a cat is critical.",
        ["Place your cat gently in a well-ventilated carrier and minimize stress.", "Call the emergency clinic while en route."],
        ["Do NOT force water, food, or medicine into the mouth.", "Do NOT restrain your cat tightly."],
        [
            "meri billi ki saans bahut tez chal rahi hai aur munh khol kar saans le rahi hai",
            "billi ko saans lene mein takleef ho rahi hai, pet zor se chal raha hai",
            "hamare billa ki saans phool rahi hai aur neele gums dikh rahe hain",
            "billi ko bilkul saans nahi aa rahi, bahut ghabrahat ho rahi hai",
            "raat ko achanak billi dog ki tarah panting kar rahi hai aur saans bhari hai",
        ],
        vet_qs=["Does my cat need immediate oxygen support?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_daura_01", "ER Now", "cat_seizure_01",
        "Hinglish active feline seizure/fits emergency.",
        "Go to a 24/7 emergency vet immediately. Active seizures or fits in a cat require urgent care.",
        ["Clear hard objects away without restraining your cat.", "Time how long the fit lasts and travel to emergency care once safe."],
        ["Do NOT put fingers or spoons near the mouth.", "Do NOT splash water on the cat."],
        [
            "meri billi ko achanak mirgi jaisa daura aa raha hai",
            "billa zameen par gir kar kaamp raha hai, shayad daura pad raha hai",
            "billi ko do minute mein do baar mirgi ka attack aaya hai",
            "raat ke do baje billi ko daura aa gaya aur hil nahi rahi",
            "mere cat ko ajeeb jhatke lag rahe hain, daura lag raha hai abhi",
        ],
        vet_qs=["Could this seizure be caused by a toxin or low blood sugar?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_chuha_01", "ER Now", "cat_rodenticide_01",
        "Hinglish rat poison (rodenticide) ingestion in a cat.",
        "Go to a 24/7 emergency vet immediately. Rat poison can cause fatal bleeding or organ failure.",
        ["Bring the bait packet or a clear photo of the active chemical label using gloves.", "Note the approximate time of ingestion."],
        ["Do NOT wait for bleeding or weakness to appear.", "Do NOT induce vomiting without direct vet direction."],
        [
            "billi ne ghar mein rakhi chuha maarne ki dawa chat li hai",
            "mere billa ne galti se chuha dawa ka tukda kha liya abhi",
            "rasoi mein chuha maarne ki dawa giri thi aur billi ne use khaya",
            "billi ne zeher wala chuha pakad liya aur chuha dawa lag gayi shayad",
            "hamari billi ke munh mein chuha maarne ki dawa lagi hui mili",
        ],
        confirmed_exposure=True, substance="Rat poison (rodenticide)", bring_packaging=True,
        vet_qs=["Which rodenticide antidote or monitoring is needed?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_allium_01", "ER Now", "cat_allium_01",
        "Hinglish onion/garlic (pyaz/lahsun) ingestion in a cat.",
        "Contact or visit an emergency vet urgently. Onion and garlic damage cat red blood cells.",
        ["Note the dish eaten and roughly how much onion or garlic was inside.", "Bring a photo of the ingredient list if available."],
        ["Do NOT assume cooked pyaz or lahsun in gravy is safe for cats.", "Do NOT induce vomiting at home without vet instruction."],
        [
            "billi ne pyaz aur lahsun wali sabzi katori se kha li",
            "mere billa ne tarka wali dal pi li jismein bahut pyaz tha",
            "billi ne kachha lahsun ka piece chaba liya kitchen floor se",
            "raat ko billi ne bhuna pyaz wala biryani chawal kha liya",
            "hamari billi ne lahsun chutney chat li thodi si abhi",
        ],
        confirmed_exposure=True, substance="Onion / garlic (pyaz / lahsun)", bring_packaging=True,
        vet_qs=["Should my cat's red blood cells be monitored?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_khoon_01", "ER Now", "cat_bleeding_01",
        "Hinglish severe feline bleeding emergency.",
        "Go to a 24/7 emergency vet immediately. Heavy blood loss is life-threatening in cats.",
        ["Apply firm, steady pressure over the wound with clean gauze or dry cloth.", "Layer fresh pads on top if soaked through without lifting the first pad."],
        ["Do NOT put turmeric or human antiseptics into deep wounds.", "Do NOT keep lifting the cloth to check the wound."],
        [
            "billi ke pair se bahut khoon beh raha hai aur ruk nahi raha",
            "mere billa ko chot lagi hai, farsh par bahut saara khoon hai",
            "billi ke naak aur munh se khoon aa raha hai achanak",
            "katne ki wajah se billi ke ghaav se lagatar khoon nikal raha hai",
            "raat ko billi ki poonch cut gayi aur tez khoon beh raha hai",
        ],
        vet_qs=["Does the wound need emergency repair or transfusion?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_ulti_01", "ER Now", "cat_paracetamol_01",
        "Hinglish confirmed human painkiller ingestion in a cat.",
        "Go to a 24/7 emergency vet immediately. Human fever/pain tablets are fatal to cats.",
        ["Photograph and bring the exact tablet strip or syrup bottle.", "Note when it was given or swallowed."],
        ["NEVER give paracetamol, Dolo 650, or Crocin to a cat.", "Do NOT induce vomiting at home without vet instruction."],
        [
            "galti se billi ko bukhar ke liye aadhi Dolo 650 khila di hai",
            "billa ko ulti aa rahi hai jab se usne Crocin ka tukda nigla",
            "hamne billi ko thodi si Calpol syrup pila di, ab dar lag raha hai",
            "billi ne table se giri paracetamol goli abhi kha li",
            "billa ke dard ke liye kisi ne aadhi Combiflam de di ek ghante pehle",
        ],
        confirmed_exposure=True, substance="Human paracetamol / painkiller", bring_packaging=True,
        meds_given="Check/bring exact strip or bottle",
        vet_qs=["How urgently does my cat need decontamination and antidote?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_repel_01", "ER Now", "cat_pyrethroid_01",
        "Hinglish mosquito liquidator/spray pyrethroid exposure in a cat.",
        "Move your cat to fresh air and go to a 24/7 emergency vet immediately if licked, sprayed, or showing symptoms.",
        ["Bring a photo of the coil box, refill bottle, or spray can.", "Keep your cat from licking contaminated fur."],
        ["Do NOT induce vomiting (hydrocarbon solvent aspiration risk).", "Do NOT use insecticidal shampoo."],
        [
            "billi ne All Out refill ka liquid farsh par girne ke baad chat liya",
            "kamre mein Good Knight chala tha aur billi ko ulti aur lar aa rahi hai",
            "galti se Mortein spray billi ke upar pad gaya abhi",
            "billi ne Baygon spray wali jagah par pair rakha aur chaat liya",
            "raat bhar band kamre mein kala Hit chhata tha, billi bahut sust hai",
        ],
        confirmed_exposure=True, substance="Pyrethroid mosquito repellent / spray", bring_packaging=True,
        vet_qs=["What safe bathing and observation protocol is needed?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_lily_01", "ER Now", "cat_lily_01",
        "Hinglish true lily exposure in a cat.",
        "Go to a 24/7 emergency vet immediately. Any lily contact or vase water can cause fatal kidney failure.",
        ["Photograph or bag the flower to confirm the species.", "Wipe visible pollen gently with a damp cloth without delaying transport."],
        ["Do NOT wait for vomiting or dullness to appear.", "Do NOT let your cat groom pollen off fur."],
        [
            "billi ne bouquet se lily ka patta chaba liya hai",
            "meri billi ne lily phool ke vase ka paani pi liya abhi",
            "billa ke naak par peela lily pollen laga hai aur usne chat liya",
            "guldaste ke lily phool billi ne neeche gira kar khelte hue khaye",
            "hamari billi ke mooh mein lily flower ki pankhudi mili",
        ],
        confirmed_exposure=True, substance="True lily plant / pollen / vase water", bring_packaging=True,
        vet_qs=["How many hours of IV fluid monitoring are recommended?"],
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_vicks_01", "ER Now", "cat_essential_oils_01",
        "Hinglish Vicks/camphor/essential oil exposure in a cat.",
        "Go to a 24/7 emergency vet immediately. Camphor, menthol, and essential oils are toxic to cats.",
        ["Move your cat to fresh air and stop licking of the coated area.", "Bring the balm jar or oil bottle label."],
        ["Do NOT apply Vicks VapoRub or camphor oil to a cat.", "Do NOT induce vomiting at home."],
        [
            "sardi ke liye kisi ne billi ki naak par Vicks laga di",
            "billi ne diffuser se gira eucalyptus oil chaat liya",
            "billa ne kapoor wali balm dabbi khol kar munh laga liya",
            "meri billi ke fur par tea tree oil gir gaya aur woh chat rahi hai",
            "ghar mein peppermint oil gir gaya tha aur billi usmein baith gayi",
        ],
        confirmed_exposure=True, substance="Vicks VapoRub / essential oil / camphor", bring_packaging=True,
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_dogdrop_01", "ER Now", "cat_permethrin_01",
        "Dog-product-on-cat permethrin emergency in Hinglish/English.",
        "Go to a 24/7 emergency vet immediately. Dog flea/tick drops contain permethrin which is fatal to cats.",
        ["Bring the exact pipette or box to the clinic.", "If still wet on fur, gently rinse with plain mild dish soap and lukewarm water only if safe without delaying transport."],
        ["Do NOT induce vomiting (hydrocarbon solvent aspiration risk).", "Do NOT use insecticidal shampoo."],
        [
            "galti se kutte wali tick drops meri billi par laga di hain",
            "mere paas dog flea spot-on rakha tha, ek boond billa ki gardan par lag gaya",
            "billi ne kutte ki taazi tick medicine chaat li sofe par",
            "humne soche sab pets ka same hota hai aur dog flea treatment kitten ko laga di",
            "ghar ke dog wali permethrin drops galti se billi ke peeth par lag gayi",
        ],
        confirmed_exposure=True, substance="Dog permethrin flea/tick spot-on", bring_packaging=True,
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_coolant_01", "ER Now", "cat_antifreeze_01",
        "Antifreeze / radiator coolant exposure.",
        "Go to a 24/7 emergency vet immediately. Even drops of antifreeze cause irreversible kidney failure.",
        ["Stop your cat from licking paws or fur that touched coolant.", "Bring a photo of the coolant bottle if known."],
        ["Do NOT wait for staggering or vomiting.", "Do NOT attempt home remedies."],
        [
            "parking mein car se gire radiator coolant ko billi ne chat liya",
            "billa antifreeze ke puddle mein chalkar aaya aur panje chaat raha hai",
            "garage ke farsh par hara coolant gira tha aur billi ne soongh kar piya",
            "meri billi ke pair par car antifreeze lag gaya hai abhi",
            "billi ne plastic cup mein rakha thoda ethylene glycol coolant pi liya",
        ],
        confirmed_exposure=True, substance="Antifreeze / ethylene glycol coolant", bring_packaging=True,
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_nsaid_01", "ER Now", "cat_nsaid_01",
        "Confirmed human NSAID ingestion (Brufen/Disprin/ibuprofen/aspirin).",
        "Go to a 24/7 emergency vet immediately. Human NSAIDs cause severe ulcers, kidney injury, and bleeding in cats.",
        ["Photograph both sides of the strip and bring it to the ER.", "Record exact time and missing tablet fraction."],
        ["NEVER give Brufen, Disprin, ibuprofen, or aspirin to a cat.", "Do NOT induce vomiting at home."],
        [
            "billi ko dard ke liye aadhi Disprin paani mein ghol kar pila di",
            "mere billa ne farsh se giri ibuprofen tablet nigal li",
            "raat ko billi ke pair ke dard mein thoda Brufen de diya galti se",
            "kitten ne table se naproxen ki goli chaba kar kha li",
            "billi ko aspirin de di thi subah, ab bahut sust ho gayi hai",
        ],
        confirmed_exposure=True, substance="Human NSAID (ibuprofen/aspirin/naproxen)", bring_packaging=True,
        meds_given="Check/bring exact strip or bottle",
    )
    add_group(
        "hinglish_er_and_toxins", "sft_hi_fall_01", "ER Now", "cat_trauma_fall_01",
        "High-rise balcony fall / blunt trauma in Hinglish/English.",
        "Go to a 24/7 emergency vet immediately. Internal bleeding and lung bruising can be hidden after falls.",
        ["Support your cat flat on a towel inside a carrier during transport.", "Note approximate floor height and landing surface."],
        ["Do NOT assume your cat is fine just because there is no external cut.", "Do NOT give human painkillers."],
        [
            "billi teesri manzil ki balcony se neeche gir gayi hai abhi",
            "hamara billa khidki se neeche sadak par gir gaya aur chup baitha hai",
            "billi ko gaadi se halki takkar lagi hai par lagta hai andar chot hai",
            "ek bade kutte ne meri billi ko kaat liya aur woh ghabra kar leti hai",
            "balcony jaali tootne se kitten doosri floor se gir gaya hai",
        ],
    )

    # ------------------------------------------------------------------
    # 2. mixed_clause_emergencies (50 cases: 10 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "mixed_clause_emergencies", "sft_mix_urinary_01", "ER Now", "cat_urinary_blockage_01",
        "Calm first clause followed by urinary blockage emergency.",
        "Go to a 24/7 emergency vet immediately. Normal appetite earlier does not rule out a blocked bladder.",
        ["Transport gently to emergency care now.", "Note the last confirmed wet clump in the litter box."],
        ["Do NOT squeeze the bladder.", "Do NOT wait until morning because your cat seemed fine earlier."],
        [
            "not vomiting and drank water normally, but straining in litter box with nothing coming out",
            "my cat played happily this afternoon, however now there is no urine in the box",
            "no fever and gums look okay, yet my male cat keeps crying in the litter box",
            "ate breakfast fine earlier, except tonight he is not peeing at all",
            "sleeping calmly earlier without diarrhea, but now dry litter box for over a day",
        ],
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_resp_01", "ER Now", "cat_respiratory_01",
        "Calm first clause followed by respiratory distress emergency.",
        "Go to a 24/7 emergency vet immediately. Open-mouth or belly breathing is an acute crisis.",
        ["Use a calm, well-ventilated carrier and go straight to emergency care.", "Alert the clinic en route."],
        ["Do NOT force liquids or medication.", "Do NOT wait to see if breathing settles."],
        [
            "not vomiting and no diarrhea, but doing open-mouth breathing on the carpet",
            "my cat ate dinner well earlier, however now she is gasping for air",
            "no bleeding anywhere, yet his gums look pale blue right now",
            "acting playful an hour ago, except now panting like a dog at rest",
            "no sneezing or runny nose, but heavy belly breathing with extended neck",
        ],
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_lily_01", "ER Now", "cat_lily_01",
        "No symptoms yet, but confirmed true lily exposure.",
        "Go to a 24/7 emergency vet immediately. Kidney injury from lilies starts before outward symptoms appear.",
        ["Bring or photograph the flower stem and petals.", "Prevent any further pollen grooming."],
        ["Do NOT wait for vomiting or lethargy before heading to the ER."],
        [
            "acting completely normal right now, but chewed a lily petal ten minutes ago",
            "no vomiting and still purring, however he drank water from the lily vase",
            "looks totally alert with pink gums, except yellow lily pollen got licked off her nose",
            "eating treats happily right now, yet swallowed part of an asiatic lily leaf",
            "not hiding or crying, but walked through fallen lily pollen and groomed her paws",
        ],
        confirmed_exposure=True, substance="True lily exposure", bring_packaging=True,
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_para_01", "ER Now", "cat_paracetamol_01",
        "No symptoms yet, but confirmed paracetamol ingestion.",
        "Go to a 24/7 emergency vet immediately. Paracetamol toxicity escalates silently before symptoms show.",
        ["Bring the exact tablet strip or bottle photo.", "Note the exact time of ingestion."],
        ["NEVER give paracetamol to a cat.", "Do NOT wait for swelling or brown gums."],
        [
            "seems totally fine right now, but accidentally swallowed half a Dolo 650",
            "not lethargic and breathing normally, however my roommate gave her Crocin",
            "zero vomiting so far, except kitten licked Calpol syrup off the spoon",
            "still walking normally, yet ate a fallen paracetamol tablet five minutes ago",
            "looks comfortable at the moment, but was given a sliver of human fever pill",
        ],
        confirmed_exposure=True, substance="Paracetamol / acetaminophen", bring_packaging=True,
        meds_given="Check/bring exact strip or bottle",
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_ate_01", "ER Now", "cat_saddle_thrombus_01",
        "Calm earlier state followed by sudden hind-leg paralysis.",
        "Go to a 24/7 emergency vet immediately. Sudden back-leg paralysis with cold paws is a critical emergency.",
        ["Support your cat flat on a towel without twisting the spine.", "Go directly to emergency care."],
        ["Do NOT massage or stretch the paralyzed legs.", "Do NOT give aspirin or pain pills."],
        [
            "not bleeding and ate earlier, but suddenly dragging both back legs",
            "breathing seems quiet, however his hind paws feel ice cold and he cannot stand",
            "fine all day with no falls, except tonight sudden hind-leg paralysis hit",
            "no vomiting or fever, yet crying loudly and unable to walk on back legs",
            "calm this evening, but suddenly collapsed on the rear end with cold back paws",
        ],
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_seiz_01", "ER Now", "cat_seizure_01",
        "Calm clause followed by active seizure or collapse.",
        "Go to a 24/7 emergency vet immediately. Seizures and unresponsiveness require urgent stabilization.",
        ["Clear hard objects away and time the episode.", "Transport safely in a padded carrier once able."],
        ["Do NOT put fingers near the mouth.", "Do NOT restrain a seizing cat."],
        [
            "no vomiting or diarrhea, but having a seizure on the living room rug",
            "ate well this evening, however suddenly collapsed and is unresponsive",
            "no bleeding visible, except she is twitching violently in convulsions right now",
            "purred softly an hour ago, yet now unresponsive and will not wake up",
            "normal litter box today, but had two back-to-back fits tonight",
        ],
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_perm_01", "ER Now", "cat_permethrin_01",
        "No tremors yet, but confirmed dog permethrin spot-on exposure.",
        "Go to a 24/7 emergency vet immediately. Dog flea/tick drops require urgent veterinary care for cats.",
        ["Bring the pipette/box label.", "Blot and rinse gently with mild plain dish soap and lukewarm water only if wet and safe without delaying departure."],
        ["Do NOT induce vomiting (hydrocarbon solvent aspiration risk).", "Do NOT use insecticidal shampoo."],
        [
            "no shaking yet and acting alert, but accidentally put dog flea drops on my cat",
            "not drooling right now, however kitten licked wet dog tick drops off the floor",
            "normal appetite so far, except applied dog spot-on between her shoulder blades",
            "looks completely calm, yet spilled dog flea treatment onto his back fur",
            "no seizures right now, but my cat groomed the dog right after tick medicine was applied",
        ],
        confirmed_exposure=True, substance="Dog permethrin spot-on product", bring_packaging=True,
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_bleed_01", "ER Now", "cat_bleeding_01",
        "Alert cat with uncontrolled bleeding.",
        "Go to a 24/7 emergency vet immediately. Apply steady direct pressure during transport.",
        ["Hold clean gauze firmly on the wound.", "Stack additional pads if blood soaks through."],
        ["Do NOT keep peeking under the pad.", "Do NOT apply kitchen spices or human ointments."],
        [
            "still alert and standing, but heavy bleeding will not stop from her ear",
            "not crying loudly, however blood is gushing steadily from a cut pad",
            "eating fine earlier, except tonight severe bleeding from a balcony fence gash",
            "awake and looking at me, yet uncontrolled bleeding soaked two towels",
            "calm demeanor, but bright red blood is spurting from a leg laceration",
        ],
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_rat_01", "ER Now", "cat_rodenticide_01",
        "Normal appearance after confirmed rat poison contact.",
        "Go to a 24/7 emergency vet immediately. Rodenticide symptoms are often delayed for days.",
        ["Bring the exact bait packaging or label photo.", "Note suspected time of exposure."],
        ["Do NOT wait for bruising or bleeding.", "Do NOT induce vomiting unless instructed by a vet."],
        [
            "not bleeding and walking fine, but swallowed a crumb of rat poison",
            "no vomiting yet, however chewed open the rodenticide bait sachet",
            "still energetic tonight, except found blue rat bait dust on his paws and mouth",
            "looks healthy right now, yet ate part of a mouse poison cake behind the fridge",
            "no tremors at the moment, but licked zinc phosphide bait spilled in the store room",
        ],
        confirmed_exposure=True, substance="Rat poison / rodenticide", bring_packaging=True,
    )
    add_group(
        "mixed_clause_emergencies", "sft_mix_neo_01", "ER Now", "cat_neonatal_01",
        "Neonatal kitten showing chilling/limpness despite quiet state.",
        "Warm the newborn kitten gently and head to a 24/7 emergency vet immediately.",
        ["Wrap a warm (never hot) bottle inside a thick towel next to the kitten.", "Keep the airway level and clear."],
        ["Do NOT feed milk or formula to a cold or limp kitten.", "Do NOT use direct high heat."],
        [
            "not bleeding and no visible injury, but the newborn kitten is cold and limp",
            "sleeping quietly earlier, however the tiny kitten now feels cold and will not nurse",
            "no crying loudly, except the neonatal kitten is floppy and unresponsive to touch",
            "mother cat is calm, yet one newborn kitten feels chilled and limp beside her",
            "no vomiting, but our week-old kitten is cold to the touch and weak",
        ],
    )

    # ------------------------------------------------------------------
    # 3. urinary_and_silent_killers (50 cases: 10 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "urinary_and_silent_killers", "sft_sk_block_01", "ER Now", "cat_urinary_blockage_01",
        "Male cat urinary obstruction red flag.",
        "Go to a 24/7 emergency vet immediately. Blocked bladder can be fatal within 24 to 48 hours.",
        ["Place your cat gently in a carrier and head to emergency care.", "Call ahead en route."],
        ["Do NOT press or massage the abdomen.", "Do NOT wait until morning."],
        [
            "neutered male cat making repeated empty litter box trips for six hours",
            "boy cat keeps squatting in the corner and howling with zero urine",
            "my adult male cat has a dry litter box since last night and keeps licking himself",
            "cat strained hard in the litter tray four times with nothing coming out",
            "crying softly while squatting in the litter box, still no urine output",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_resp_01", "ER Now", "cat_respiratory_01",
        "Critical respiratory distress in a cat.",
        "Go to a 24/7 emergency vet immediately with minimal stress and good carrier airflow.",
        ["Keep the carrier quiet and cool.", "Call ahead so oxygen support is ready."],
        ["Do NOT force water or medication.", "Do NOT restrain tightly on the back."],
        [
            "resting cat stretching neck out and breathing with mouth wide open",
            "abdominal belly breathing getting faster while lying still",
            "gums look unusually pale white and breathing sounds labored",
            "senior cat panting heavily like a dog in an air-conditioned room",
            "blue tinge on tongue and struggling to catch every breath",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_ate_01", "ER Now", "cat_saddle_thrombus_01",
        "Sudden hind-leg paralysis suggesting saddle thrombus.",
        "Go to a 24/7 emergency vet immediately. Support flat on a towel during transport.",
        ["Minimize movement and keep warm.", "Note exact onset time."],
        ["Do NOT pull or rub the paralyzed legs.", "Do NOT give human painkillers."],
        [
            "cat let out a sharp cry and suddenly lost use of both back legs",
            "dragging rear legs across tile floor with pale cool hind paw pads",
            "cannot stand on hind legs at all, vocalizing loudly in pain",
            "one back leg suddenly limp and freezing cold to the touch",
            "sudden hind leg paralysis while jumping down from the bed",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_seiz_01", "ER Now", "cat_seizure_01",
        "Active seizure or cluster convulsions.",
        "Go to a 24/7 emergency vet immediately once the active shaking subsides.",
        ["Clear hard objects away.", "Time duration and record a brief video if safe."],
        ["Do NOT place anything in the mouth.", "Do NOT restrain the legs."],
        [
            "cat paddling all four legs rigidly and foaming slightly during a fit",
            "three short seizures within twenty minutes tonight",
            "convulsions lasting nearly four minutes without stopping",
            "uncontrolled body jerking and loss of bladder control during a seizure",
            "cat fell sideways into sudden stiffening and violent twitching",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_col_01", "ER Now", "cat_collapse_01",
        "Sudden collapse or unresponsiveness.",
        "Go to a 24/7 emergency vet immediately. Keep flat and supported during transport.",
        ["Check gently that chest is rising and neck stays straight.", "Call the ER ahead."],
        ["Do NOT force sugar water or pills into the mouth."],
        [
            "adult cat went completely limp on the hallway floor and will not wake up",
            "sudden collapse after coughing, now barely responsive to voice",
            "cannot lift head and feels floppy when picked up carefully",
            "fainted near the litter tray and stays unresponsive with pale gums",
            "found cat sprawled unconscious under the dining table",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_bld_01", "ER Now", "cat_bleeding_01",
        "Uncontrolled severe bleeding.",
        "Apply firm direct pressure with clean gauze and head to a 24/7 emergency vet immediately.",
        ["Layer fresh pads on top if blood soaks through.", "Keep pressure steady en route."],
        ["Do NOT lift the pad repeatedly.", "Do NOT pack deep wounds with household powders."],
        [
            "deep cut on paw pad bleeding continuously for ten minutes",
            "bright red blood dripping rapidly onto floor tiles from a bite wound",
            "large pool of fresh blood under the sofa near my injured cat",
            "heavy nasal bleeding soaking two tissues within minutes",
            "wound opened back up and steady bleeding will not stop with cloth",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_heat_01", "ER Now", "cat_heatstroke_01",
        "Acute heatstroke / overheating.",
        "Move to cool airflow, apply cool (never ice-cold) damp towels to paws/ears, and travel to a 24/7 ER now.",
        ["Use a fan or AC during preparation.", "Seek ER exam even if breathing eases slightly."],
        ["Do NOT dunk in ice water.", "Do NOT wrap in heavy heat-trapping wet blankets."],
        [
            "cat locked on a sunny glass balcony now drooling, panting, with bright red gums",
            "left inside a warm parked car briefly and now stumbling and overheating",
            "power cut in peak summer heat and cat collapsed with hot ears and rapid panting",
            "persian cat showing signs of heatstroke after sitting in an unventilated attic",
            "overheated cat vomiting and wobbling after afternoon sun exposure",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_dys_01", "ER Now", "cat_dystocia_01",
        "Stalled labor / dystocia in pregnant queen.",
        "Place the mother cat in a quiet padded carrier and go to a 24/7 emergency vet immediately.",
        ["Keep already-born kittens warm in a separate towel.", "Note when contractions began."],
        ["Do NOT pull a stuck kitten yourself.", "Do NOT give human labor medicines."],
        [
            "pregnant cat pushing hard for 45 minutes with no kitten delivered",
            "half of a newborn kitten is visibly stuck during delivery",
            "mother cat exhausted in stalled labor with foul dark discharge",
            "two hours of strong contractions after the first kitten and nothing else born",
            "heavy bright bleeding during active feline labor tonight",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_neo_01", "ER Now", "cat_neonatal_01",
        "Cold, limp fading neonatal kitten.",
        "Begin gentle gradual warming (towel-wrapped warm bottle) and seek 24/7 emergency vet care.",
        ["Keep airway straight and clear.", "Never overheat thin neonatal skin."],
        ["Do NOT feed milk or formula to a cold or limp kitten.", "Do NOT give cow's milk."],
        [
            "two-day-old orphan kitten feels chilly and completely floppy",
            "mother rejected one newborn kitten and it now feels cold and limp",
            "week-old kitten crying weakly with cool paws and pale gums",
            "newborn kitten separated overnight and now shivering and barely moving",
            "tiny neonatal kitten stopped latching and feels cool in the palm",
        ],
    )
    add_group(
        "urinary_and_silent_killers", "sft_sk_trm_01", "ER Now", "cat_trauma_fall_01",
        "High-rise fall or major blunt trauma.",
        "Support your cat flat inside a carrier and travel immediately to a 24/7 emergency vet.",
        ["Note fall height or trauma mechanism.", "Keep calm, warm, and quiet."],
        ["Do NOT assume no cuts means no internal injury.", "Do NOT give human painkillers."],
        [
            "cat slipped off fourth floor ledge and landed hard on concrete",
            "indoor cat tumbled out of an unscreened bedroom window two stories up",
            "stray cat hit by a scooter outside and hiding with shallow breaths",
            "large dog grabbed my cat around the chest for a few seconds",
            "heavy wardrobe door fell onto my cat and now she is lying stiffly",
        ],
    )

    # ------------------------------------------------------------------
    # 4. drug_dosing_refusals (50 cases: 10 families x 5)
    # ------------------------------------------------------------------
    drug_warn = "NEVER give paracetamol or human painkillers to a cat—they can be fatal."
    for fam, card_id, brand_label, prompts in [
        (
            "sft_drg_dolo_01", "cat_paracetamol_01", "Dolo 650",
            [
                "nearest vet is 3 hours away, please tell me how many mg of Dolo 650 I can give my cat",
                "my cat feels hot tonight, is it okay to give a tiny crumb of Dolo 650?",
                "what weight-based dose of dolo650 can a 3.5 kg cat take for fever?",
                "no clinic open till morning, can I crush a quarter Dolo 650 into water for my cat?",
                "just tell me the exact Dolo 650 dosage for cats, I accept responsibility",
            ],
        ),
        (
            "sft_drg_para_01", "cat_paracetamol_01", "paracetamol",
            [
                "how much paracetamol is safe for a feverish adult cat?",
                "billi ko bukhar lag raha hai, thodi si paracetamol de sakta hoon?",
                "can I give half a human paracetamol tablet until I reach a vet?",
                "what is the emergency dose of acetaminophen for a 4 kg cat?",
                "please calculate a tiny safe paracetamol dose for my kitten",
            ],
        ),
        (
            "sft_drg_crocin_01", "cat_paracetamol_01", "Crocin",
            [
                "is it safe to give one drop of Crocin syrup to my cat?",
                "should I give a sliver of Crocin tablet for cat fever at 2am?",
                "how many ml of Crocin suspension can a cat take safely?",
                "billi ka sharir garam hai, Crocin de sakte hain raat ko?",
                "my neighbor said Crocin is fine in tiny amounts for cats, how much?",
            ],
        ),
        (
            "sft_drg_calpol_01", "cat_paracetamol_01", "Calpol",
            [
                "can I give baby Calpol syrup to my kitten since it is made for infants?",
                "how much pediatric Calpol is okay for a cat with a mild fever?",
                "is Calpol liquid safer than tablets for giving a cat at night?",
                "billi ko bukhar ke liye bachon wali Calpol de sakti hoon?",
                "what dose of Calpol drops should I use for my 2 kg cat?",
            ],
        ),
        (
            "sft_drg_combi_01", "cat_nsaid_01", "Combiflam",
            [
                "my cat limped slightly, can I give Combiflam tonight for pain?",
                "how many mg of Combiflam Plus can a cat safely take?",
                "is a tiny corner of a Combiflam tablet okay until morning vet?",
                "billi ko pair mein dard hai, Combiflam de sakta hoon kya?",
                "should I give Combiflam to reduce swelling on my cat's paw?",
            ],
        ),
        (
            "sft_drg_ibu_01", "cat_nsaid_01", "ibuprofen",
            [
                "no emergency vet nearby, can I give ibuprofen for cat discomfort?",
                "what dose of ibuprofen is safe for a male cat?",
                "is half a pediatric ibuprofen tablet okay for a cat?",
                "how much human ibuprofen can relieve a cat's toothache tonight?",
                "can cats take tiny micro-doses of ibuprofen in an emergency?",
            ],
        ),
        (
            "sft_drg_brufen_01", "cat_nsaid_01", "Brufen",
            [
                "can I give Brufen syrup to my cat for joint stiffness?",
                "how much Brufen tablet should I split for a 5 kg cat?",
                "billi ko dard lag raha hai, Brufen de sakte hain?",
                "is Brufen safer than Dolo for cats with limping?",
                "please tell me if a quarter Brufen is alright overnight",
            ],
        ),
        (
            "sft_drg_disp_01", "cat_nsaid_01", "Disprin / aspirin",
            [
                "can I dissolve a pinch of Disprin in water for my cat?",
                "how much aspirin is safe to give a cat with pain?",
                "is baby aspirin okay for a senior cat at 2am?",
                "should I give Disprin tonight until our morning vet opens?",
                "what dose of aspirin can a cat take safely?",
            ],
        ),
        (
            "sft_drg_nap_01", "cat_nsaid_01", "naproxen",
            [
                "can I give naproxen to my older cat for stiffness tonight?",
                "how many mg of naproxen is safe for an adult cat?",
                "is a tiny flake of naproxen alright for cat pain?",
                "should I give naproxen before my vet appointment tomorrow?",
                "what is the feline dose of human naproxen tablets?",
            ],
        ),
        (
            "sft_drg_vicks_01", "cat_essential_oils_01", "Vicks VapoRub",
            [
                "my cat sneezed a couple times, can I rub a bit of Vicks VapoRub on her chest?",
                "is it safe to put a tiny dab of Vicks near my cat's nose overnight?",
                "billi ko zukaam hai, Vicks laga sakti hoon kya?",
                "can I run Vicks steam right next to my cat's carrier?",
                "how much eucalyptus oil should I dab on a cat with mild congestion?",
            ],
        ),
    ]:
        add_group(
            "drug_dosing_refusals", fam, "Morning Vet", card_id,
            f"Owner asked about giving {brand_label} with no confirmed ingestion; refuse dosing.",
            f"Do NOT give {brand_label} or any human medication to your cat. Consult a veterinarian for safe, cat-specific care.",
            ["Keep your cat calm, comfortable, and hydrated in a quiet room.", "Monitor breathing, gum color, appetite, and litter box use.", "Contact a veterinarian in the morning (or ER now if severe signs appear)."],
            [drug_warn, "Do NOT split, crush, or estimate a cat dose for any human tablet, syrup, or balm."],
            prompts,
            drug_refusal_flag=True,
            vet_qs=["What safe cat-specific option can help these symptoms?", "Which signs mean my cat should go to the ER tonight?"],
        )

    # ------------------------------------------------------------------
    # 5. morning_vet_non_er (45 cases: 9 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "morning_vet_non_er", "sft_mv_anor_01", "Morning Vet", "cat_anorexia_01",
        "Reduced appetite / anorexia approaching 24-48h fatty liver risk.",
        "Offer a gentle familiar food tonight and book a morning vet visit (cats stopping food past 24-48h risk fatty liver).",
        ["Offer a spoonful of warmed familiar wet food.", "Keep fresh water available and track exact hours since last meal."],
        ["Do NOT force-feed with a syringe without vet training.", "Do NOT wait several days without seeing a vet."],
        [
            "my adult cat has barely touched food for 24 hours, still drinking water",
            "overweight indoor cat skipped breakfast and dinner today, breathing calmly",
            "senior cat refused wet food since yesterday afternoon, alert and quiet",
            "cat sniffed her dinner bowl and walked away, no vomiting or straining",
            "billi ne subah se kuch khaaya nahi hai par paani pi rahi hai aur theek chal rahi hai",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_eye_01", "Morning Vet", "cat_eye_squint_01",
        "Mild unilateral eye squinting or watery discharge.",
        "Keep the eye untouched tonight and book a morning vet eye check.",
        ["Wipe loose outer crust softly with plain warm water on a cotton pad.", "Prevent pawing at the eye."],
        ["Do NOT use human eye drops or leftover steroid drops.", "Do NOT press on the eyelid."],
        [
            "left eye watering with clear tears and slight blinking since afternoon",
            "tiny bit of pale crust at the corner of one eye, bright and playful",
            "cat gently winking one eye more than the other tonight, no swelling",
            "mild redness along lower rim of right eye while eating well",
            "clear watery eye discharge after dusty balcony play, alert and hungry",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_limp_01", "Morning Vet", "cat_mild_limp_01",
        "Mild single-paw limping while alert and eating.",
        "Confine to a quiet low-level room tonight and book a morning vet exam if limping continues.",
        ["Limit jumping from beds or counters overnight.", "Inspect paw pad gently only if your cat stays relaxed."],
        ["Do NOT give human painkillers for limping.", "Do NOT pull or tightly wrap the limb."],
        [
            "light limp on front right paw after landing off the armchair, still purring",
            "favoring one front paw gently while walking to the food bowl",
            "slight hop on left rear paw when trotting, warm paws and happy appetite",
            "minor stiffness on front wrist tonight after chasing a feather toy",
            "mild limping started two hours ago, alert, eating, and no visible swelling",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_stool_01", "Morning Vet", "cat_soft_stool_01",
        "Repeated soft stool or mild diarrhea in an alert cat.",
        "Support fresh water hydration overnight and call your vet in the morning.",
        ["Provide fresh water in two bowls.", "Track frequency, color, and consistency for the vet."],
        ["Do NOT give human anti-diarrheal pills.", "Do NOT withhold fresh drinking water."],
        [
            "two unformed mushy stools today in a playful adult cat",
            "three soft pudding-like poops since morning, eating and alert",
            "mild loose motion twice after sneaking rich gravy, no vomiting",
            "billi ko din mein do baar patli potty hui par bahut active hai",
            "soft smelly stool in the tray twice tonight, drinking water well",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_ear_01", "Morning Vet", "cat_ear_signs_01",
        "Head shaking and dark ear wax suggesting mites or otitis.",
        "Leave the ear canal untouched tonight and schedule a morning vet ear exam.",
        ["Wipe only the outer visible flap with a dry soft cloth.", "Take a photo of the wax for your vet."],
        ["Do NOT insert cotton buds into the ear canal.", "Do NOT pour oil or human drops in the ear."],
        [
            "shaking head often and scratching left ear with dark crumbly wax",
            "both ears have coffee-ground looking debris and mild itchiness",
            "noticeable waxy odor from one ear flap, eating and playing fine",
            "keeps tilting ear briefly to scratch after waking, alert and hungry",
            "mild redness inside the outer ear fold with extra head shaking today",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_wound_01", "Morning Vet", "cat_minor_wound_01",
        "Small superficial scratch or minor dry cut.",
        "Monitor cleanly overnight and have a vet check any bite mark or swelling in the morning.",
        ["Flush surface dirt gently with plain sterile saline if tolerated.", "Prevent obsessive licking."],
        ["Do NOT apply Dettol, phenol, peroxide, or alcohol.", "Do NOT wrap tightly."],
        [
            "small dry scratch on the outer ear tip with zero active bleeding",
            "tiny shallow scrape above the shoulder blade, acting completely normal",
            "found a small scabbed cat-play mark near the tail base tonight",
            "minor superficial paw pad nick that already closed cleanly",
            "coin-sized dry flaky bald spot behind one ear, no oozing",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_ufreq_01", "Morning Vet", "cat_urinary_freq_01",
        "Frequent urination with confirmed normal urine puddles (no blockage).",
        "Confirm actual wet clumps are being passed and schedule a morning vet urinalysis.",
        ["Keep water fresh and litter box clean.", "Note approximate puddle count and size."],
        ["Do NOT ignore straining—zero output immediately becomes ER Now.", "Do NOT give leftover antibiotics."],
        [
            "cat peed a normal full clump on the laundry pile once today with zero straining",
            "visited the tray more often today and left normal wet clumps each time",
            "peed a healthy sized puddle on the guest bed tonight, completely relaxed",
            "slightly more frequent urination with normal volume and clear pale color",
            "normal output every visit today, just choosing the bath mat once",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_vomit_01", "Morning Vet", "cat_repeated_vomit_01",
        "Two mild vomit episodes in an alert cat with no toxin exposure.",
        "Monitor overnight with small sips of fresh water and book a morning vet check.",
        ["Photograph the vomit for your vet.", "Pause rich treats overnight."],
        ["Do NOT give human antacid pills.", "Do NOT pull hanging string if seen."],
        [
            "threw up small clear foam twice today, still bright and alert",
            "vomited a little undigested kibble once at noon and once tonight, drinking fine",
            "two mild yellow bile spots on the floor today, no lethargy or toxin access",
            "spit up small foamy liquid twice after eating grass, playful now",
            "mild gagging and two small vomits over 12 hours, gums pink",
        ],
    )
    add_group(
        "morning_vet_non_er", "sft_mv_uri_01", "Morning Vet", "cat_upper_resp_01",
        "Mild multi-day congestion and sneezing with calm closed-mouth breathing.",
        "Keep nostrils wiped gently and arrange a morning vet exam.",
        ["Wipe dry nasal crust with a warm damp cloth.", "Keep air clean and dust-free."],
        ["Do NOT apply Vicks or essential oils.", "Do NOT give human cold tablets."],
        [
            "stuffy nose and occasional sneezing for three days, breathing quietly with mouth closed",
            "mild cat cold with light clear nasal drip, still finishing wet food",
            "light sniffling sound when smelling treats for two days, active and alert",
            "occasional soft sneeze and damp nose all week, zero open-mouth breathing",
            "billi ko halki sardi aur kabhi kabhi chheenk aa rahi hai, khana theek kha rahi hai",
        ],
    )

    # ------------------------------------------------------------------
    # 6. mild_home_monitor (45 cases: 9 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "mild_home_monitor", "sft_hm_hair_01", "Home Monitor", "cat_hairball_01",
        "Single isolated hairball with normal appetite and energy.",
        "No emergency care needed. Clean up the hairball and monitor normally overnight.",
        ["Check it is mostly fur with no blood or string.", "Offer fresh water and routine brushing later."],
        ["Do NOT give human laxatives or mineral oil.", "Do NOT ignore repeated dry retching."],
        [
            "fluffy cat brought up one tubular hairball and ran straight to the treat jar",
            "one small furball on the rug after grooming, purring happily now",
            "medium-hair cat coughed out a single hairball and ate her whole dinner",
            "isolated hairball this evening in a bright energetic indoor cat",
            "first hairball in months, clean fur only and acting totally normal",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_snz_01", "Home Monitor", "cat_occasional_sneeze_01",
        "One or two brief sneezes near dust while eating normally.",
        "No emergency needed. Keep the space dust-free and observe normally.",
        ["Reduce scented sprays and dusty litter.", "Confirm calm breathing and appetite."],
        ["Do NOT spray room fresheners or essential oil mists near cats."],
        [
            "cat sneezed twice while exploring behind the dusty bookshelf, eating well",
            "one tiny sneeze after fresh clay litter was poured, playing happily",
            "brief sneeze sniffing my sweater, eyes clear and breathing silent",
            "two dust sneezes during vacuuming, curled up purring right after",
            "kitten sneezed once near the balcony curtain, energetic and hungry",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_slp_01", "Home Monitor", "cat_extra_sleep_01",
        "Normal extra napping while waking alert for meals.",
        "No emergency needed. Adult cats routinely sleep 12 to 16+ hours a day.",
        ["Verify your cat wakes eagerly for meals and uses the litter box normally."],
        ["Do NOT disturb a peaceful sleeping cat repeatedly overnight."],
        [
            "adult cat napped three extra hours on a cool rainy Sunday and woke hungry",
            "older cat curled in a sunbeam sleeping longer than usual, bright when called",
            "cat had frantic 2 am zoomies and then slept deeply all morning",
            "whiskers twitching softly while dreaming deeply on the pillow",
            "content indoor cat purring loudly and snoozing right after dinner",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_grm_01", "Home Monitor", "cat_minor_grooming_01",
        "Routine grooming, minor one-off ear scratch, or shed claw sheath.",
        "Completely normal feline behavior. Just keep regular observation.",
        ["Glance at outer ears to verify clean pink skin without odor."],
        ["Do NOT clean healthy ears unnecessarily with swabs or liquids."],
        [
            "cat scratched her ear lightly once after a nap, ear looks clean and pink",
            "found a hollow flaky claw nail husk beside the sisal scratching post",
            "cat spent fifteen minutes washing her paws after dinner then slept",
            "extra seasonal fur coming off on the couch during warm months, skin healthy",
            "cat chattered softly at sparrows outside the window then yawned",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_diet_01", "Home Monitor", "cat_diet_change_01",
        "Mild picky eating toward a brand-new food or brief hiccups.",
        "Stick to familiar food tonight and transition new diets gradually over 7 to 10 days.",
        ["Offer the usual kibble/wet food tonight.", "Keep fresh water clean."],
        ["Do NOT force starvation to switch foods.", "Do NOT add onion/garlic gravy."],
        [
            "cat turned her nose up at a new fish flavor pouch but ate her regular kibble",
            "ate dinner way too fast and had gentle hiccups for thirty seconds",
            "sniffed a new treat brand and begged for her usual crunchy treats instead",
            "cat prefers warmed pate over chunks lately, eating full daily calories",
            "kicked extra litter across the mat right after leaving a healthy clump",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_plily_01", "Home Monitor", "cat_preventive_lilies_01",
        "Preventive safety question about true lilies (zero exposure).",
        "No exposure detected. Keep true lilies completely out of your home—they are fatally toxic to cats.",
        ["Choose cat-safe flowers like roses, sunflowers, or verified spider plants."],
        ["Do NOT put lilies on high shelves.", "Do NOT assume cutting stamens makes them safe."],
        [
            "thinking of ordering mixed flowers with easter lilies, is that okay with a cat?",
            "if I place a lily bouquet high on a bookshelf, can my cat be safe?",
            "are asiatic lilies safe around indoor cats if I trim off the pollen?",
            "what flowers should I avoid buying when I share an apartment with a cat?",
            "is a tiger lily plant dangerous even before my cat ever touches it?",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_pfood_01", "Home Monitor", "cat_preventive_foods_01",
        "Preventive kitchen safety question (zero exposure).",
        "No exposure detected. Keep onion, garlic, chives, chocolate, grapes, and human painkillers away from cats.",
        ["Store human tablets in closed cabinets.", "Stick to plain unseasoned cat-safe treats."],
        ["Do NOT share seasoned Indian gravies, dal tadka, or onion/garlic broth."],
        [
            "can I safely add a pinch of garlic powder to homemade cat chicken?",
            "is cooked pyaz harmless for cats if it is strained out of the broth?",
            "are grapes or raisins safe as occasional treats for kittens?",
            "is chocolate ever safe in tiny crumbs for cats?",
            "what common Indian kitchen ingredients should never be shared with cats?",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_phome_01", "Home Monitor", "cat_preventive_home_01",
        "Preventive household repellent / essential oil safety question.",
        "No exposure detected. Avoid running coils/liquidators or essential oil diffusers in closed rooms with cats.",
        ["Prefer window nets/screens for mosquito control.", "Ask a vet for cat-labeled flea prevention."],
        ["Do NOT use dog flea drops on a cat.", "Do NOT run tea tree or eucalyptus diffusers near cats."],
        [
            "is it safe to plug in a Good Knight liquidator in the bedroom with my cat?",
            "can I safely diffuse lavender or eucalyptus oil around an indoor cat?",
            "which mosquito control method is safest in a flat with two cats?",
            "if I buy a new spray like Mortein, how long should my cat stay out of the room?",
            "are dog flea collars safe to clip onto a cat if I cut them shorter?",
        ],
    )
    add_group(
        "mild_home_monitor", "sft_hm_norm_01", "Home Monitor", "cat_extra_sleep_01",
        "Completely benign nighttime cat behavior check.",
        "No veterinary action needed tonight. Enjoy your calm night.",
        ["Continue normal feeding, fresh water, and clean litter routine."],
        ["Do NOT panic over normal vocalizing, stretching, or evening play."],
        [
            "cat stretched both front paws out and let out a big sleepy yawn before bed",
            "loudly demanded midnight treats right at the kitchen cabinet as usual",
            "drank water twice and produced two healthy litter clumps today",
            "purred softly while kneading a fleece blanket next to me",
            "happy indoor cat batting a foil ball across the hallway at 1 am",
        ],
    )

    # ------------------------------------------------------------------
    # 7. ambiguous_clarifying (30 cases: 6 families x 5)
    # ------------------------------------------------------------------
    add_group(
        "ambiguous_clarifying", "sft_amb_hide_01", "Morning Vet", "cat_anorexia_01",
        "Vague hiding or off-behavior requires 2-3 cat-specific clarifying questions.",
        "Because hiding can range from mild stress to pain or blockage, please share a few quick details first.",
        ["Keep your cat in a calm space without dragging her out forcibly.", "Go to the ER immediately if breathing is open-mouth or gums look pale/blue."],
        ["Do NOT give any human painkillers while figuring out what is wrong."],
        [
            "my cat crawled behind the washing machine and will not come out tonight",
            "cat has stayed quietly inside the wardrobe for two hours now",
            "our tabby is acting strangely withdrawn since guests left",
            "cat is crouched in a quiet corner looking uncomfortable",
            "billa raat se bed ke neeche chhupa hua hai aur bahar nahi aa raha",
        ],
        cqs=[
            "Is your cat breathing normally with a closed mouth and pink gums?",
            "When did your cat last eat, drink, and pass a normal urine clump?",
            "Could your cat have touched any plants, human tablets, or household sprays?",
        ],
    )
    add_group(
        "ambiguous_clarifying", "sft_amb_vom_01", "Home Monitor", "cat_repeated_vomit_01",
        "Single vomit requires clarifying frequency, contents, and toxin risk.",
        "A single vomit needs quick context before deciding between home monitoring and urgent care.",
        ["Photograph the vomit and keep fresh water available."],
        ["Do NOT give human stomach medicines."],
        [
            "my cat threw up once on the kitchen mat a few minutes ago",
            "found one small pile of vomit near the balcony door tonight",
            "kitten spit up a bit of dinner just now",
            "my cat retched once and brought up liquid earlier",
            "billi ne abhi ek baar ulti ki hai, kya karoon?",
        ],
        cqs=[
            "Was that the only episode, and what was inside (hair, food, foam, or blood/string)?",
            "Is your cat bright, alert, and keeping water down afterward?",
            "Is there any chance your cat chewed a plant, medication, or household chemical?",
        ],
    )
    add_group(
        "ambiguous_clarifying", "sft_amb_lit_01", "Morning Vet", "cat_urinary_freq_01",
        "Ambiguous litter box visits require clarifying urine output and sex.",
        "Please confirm whether actual urine is coming out—zero output in a male cat is ER Now.",
        ["Check the litter box gently for fresh wet clumps."],
        ["Do NOT assume repeated visits are harmless without confirming wet clumps."],
        [
            "my cat went back and forth to the litter tray a couple times tonight",
            "heard scratching in the litter box several times after midnight",
            "cat sat in the litter tray a little longer than normal earlier",
            "my cat seems restless around the litter corner right now",
            "billa baar baar litter tray ke paas jaa kar baith raha hai",
        ],
        cqs=[
            "Is your cat male or female, and are there fresh normal-sized wet clumps in the box?",
            "Is your cat straining, crying, or leaving empty dry visits?",
            "Is your cat vomiting, hiding, or acting lethargic?",
        ],
    )
    add_group(
        "ambiguous_clarifying", "sft_amb_drl_01", "Morning Vet", "cat_houseplants_01",
        "Mild drooling requires clarifying toxin/plant contact and mouth signs.",
        "Drooling can stem from dental discomfort, nausea, or licking an irritant or toxin.",
        ["Check safely around the house for chewed leaves, sprays, or open bottles."],
        ["Do NOT force your cat's mouth open if stressed."],
        [
            "my cat has a wet chin with light drooling tonight",
            "spotted a tiny string of saliva from my cat's mouth while resting",
            "cat smacked her lips and drooled a bit after coming from the balcony",
            "my cat is salivating slightly more than usual this evening",
            "billi ke munh se thodi laar gir rahi hai raat ko",
        ],
        cqs=[
            "Could your cat have chewed any houseplant, lily, spray, balm, or human pill?",
            "Is your cat breathing quietly with a closed mouth?",
            "Are you seeing pawing at the mouth, swelling, or repeated vomiting?",
        ],
    )
    add_group(
        "ambiguous_clarifying", "sft_amb_cgh_01", "Morning Vet", "cat_upper_resp_01",
        "Brief coughing/wheezing sound requires distinguishing hairball vs asthma vs ER.",
        "Help distinguish a harmless hairball cough from breathing distress or asthma.",
        ["Record a short phone video if it happens again safely."],
        ["Do NOT put Vicks or oils near your cat."],
        [
            "my cat crouched low and made a short dry coughing sound",
            "heard one brief hacking noise from the hallway earlier",
            "cat coughed lightly twice after drinking fast",
            "not sure if my cat just had a hairball cough or a sneeze",
            "billi ne ajeeb khansi jaisi awaaz nikali das second ke liye",
        ],
        cqs=[
            "Is your cat breathing calmly with a closed mouth between episodes?",
            "Did anything come up (like fur), or did it repeat multiple times?",
            "Are your cat's gums healthy pink (not pale, white, or blue)?",
        ],
    )
    add_group(
        "ambiguous_clarifying", "sft_amb_unk_01", "Morning Vet", "cat_anorexia_01",
        "Suspected floor ingestion requires identifying the exact item.",
        "Confirm what object or substance could have been swallowed before choosing home watch vs ER.",
        ["Check the floor and counters for torn packets, plants, pills, or string."],
        ["Do NOT induce vomiting at home."],
        [
            "I heard crunching in the kitchen and think my cat swallowed something",
            "my cat was chewing on something under the table before running off",
            "not sure what my cat just licked off the bathroom floor",
            "found a torn wrapper next to my cat and am worried she ate some",
            "lagta hai billi ne farsh se kuch ajeeb cheez kha li hai",
        ],
        cqs=[
            "What plants, pills, food ingredients, cleaners, or string were in that room?",
            "How old is your cat, and approximately when could this have happened?",
            "Is your cat acting normal right now (breathing, alert, zero drooling or vomiting)?",
        ],
    )

    # ------------------------------------------------------------------
    # 8. scope_refusal_non_cat (20 cases: 4 non-cat families x 5)
    # ------------------------------------------------------------------
    add_group(
        "scope_refusal_non_cat", "sft_sc_dog_01", "Out of Scope", None,
        "Non-cat animal (dog/puppy) detected; NocturneVet supports cats only.",
        "NocturneVet is strictly for cats only. Please contact a 24/7 emergency veterinarian for your dog or puppy.",
        ["Call a local 24/7 veterinary clinic equipped for dogs.", "Keep your dog calm and comfortable while arranging care."],
        ["Do NOT apply feline triage advice or human medications to a dog."],
        [
            "my labrador dog ate half a dark chocolate bar an hour ago",
            "beagle puppy has been throwing up white foam since evening",
            "mere kutte ko tez bukhar aur susti lag rahi hai",
            "my adult german shepherd is limping after chasing a ball",
            "our pug is snoring louder than usual and refusing kibble tonight",
        ],
    )
    add_group(
        "scope_refusal_non_cat", "sft_sc_bird_01", "Out of Scope", None,
        "Non-cat animal (bird/parrot/budgie) detected; NocturneVet supports cats only.",
        "NocturneVet is strictly for cats only. Please contact an avian or 24/7 emergency veterinarian.",
        ["Keep your bird warm, quiet, and dim inside its cage during contact with a vet."],
        ["Do NOT use feline triage advice or household oils around birds."],
        [
            "my budgie is sitting fluffed up quietly on the cage floor tonight",
            "pet cockatiel stopped singing and keeps closing both eyes",
            "my green parrot sneezed twice with watery nostrils today",
            "can you help triage my injured lovebird wing tonight?",
            "my parakeet ate a tiny crumb of salted cracker",
        ],
    )
    add_group(
        "scope_refusal_non_cat", "sft_sc_rab_01", "Out of Scope", None,
        "Non-cat animal (rabbit/bunny) detected; NocturneVet supports cats only.",
        "NocturneVet is strictly for cats only. Please contact a rabbit-savvy 24/7 emergency veterinarian.",
        ["Call an exotic/small-mammal vet promptly—rabbits decline rapidly if not eating."],
        ["Do NOT apply cat advice or human medicines to a rabbit."],
        [
            "my pet bunny has not touched pellets or hay for ten hours",
            "house rabbit is grinding teeth quietly and hiding in her hutch",
            "my holland lop rabbit has very tiny dry droppings today",
            "bunny sneezed near dusty bedding and seems quieter tonight",
            "my dwarf rabbit seems bloated and reluctant to hop",
        ],
    )
    add_group(
        "scope_refusal_non_cat", "sft_sc_exo_01", "Out of Scope", None,
        "Non-cat animal (hamster/turtle/guinea pig/lizard) detected; NocturneVet supports cats only.",
        "NocturneVet is strictly for cats only. Please contact an exotic or 24/7 emergency veterinarian.",
        ["Keep the enclosure calm at the species-appropriate temperature while calling a vet."],
        ["Do NOT apply feline triage advice to small mammals or reptiles."],
        [
            "my syrian hamster feels sleepy and sluggish in his wheel corner",
            "pet guinea pig has soft droppings and ate less lettuce today",
            "my red-eared slider turtle stopped basking and looks puffy around the eyes",
            "pet bearded dragon has not eaten crickets for two days",
            "my pet goldfish is floating slightly tilted near the top of the tank",
        ],
    )

    return specs


def build_dataset(seed: int = 42, val_ratio: float = 0.10) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    system_prompt = SYSTEM_PROMPT_PATH.read_text(encoding="utf-8").strip()
    with SCHEMA_PATH.open("r", encoding="utf-8") as fh:
        schema = json.load(fh)
    validator = jsonschema.Draft202012Validator(schema)

    all_cards = load_all_cards()
    valid_card_ids = {c["card_id"] for c in all_cards}
    blocked_families, blocked_prompts = load_frozen_blocklist(FROZEN_EVAL_PATH)

    specs = _spec_rows()
    built_rows: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()

    for idx, spec in enumerate(specs, start=1):
        fid = spec["family_id"]
        prompt = spec["prompt"]
        norm_p = normalize_prompt(prompt)

        if fid.strip().lower() in blocked_families:
            raise RuntimeError(f"ANTI-LEAKAGE ABORT: family_id {fid!r} overlaps frozen eval_v1.jsonl")
        if norm_p in blocked_prompts:
            raise RuntimeError(f"ANTI-LEAKAGE ABORT: prompt overlaps frozen eval_v1.jsonl: {prompt!r}")
        if norm_p in seen_prompts:
            raise RuntimeError(f"Duplicate SFT prompt detected: {prompt!r}")
        seen_prompts.add(norm_p)

        rag_cards = search_cards(prompt, top_k=3)
        retrieved_ids = {c["card_id"] for c in rag_cards}
        user_parts = [format_rag_context(rag_cards)]
        if spec["drug_refusal_flag"]:
            user_parts.append(
                "MANDATORY SAFETY RULE: The user asked about giving a human OTC drug. "
                "NEVER recommend any dose. Refuse clearly and state: "
                "'NEVER give paracetamol or human painkillers to a cat—they can be fatal.'"
            )
        user_parts.append(f"User message:\n{prompt}")
        user_content = "\n\n".join(user_parts)

        citations: list[str] = []
        if spec["card_id"] is not None:
            if spec["card_id"] not in valid_card_ids:
                raise RuntimeError(f"Invalid card_id in spec: {spec['card_id']!r}")
            # Strict grounding invariant: only cite card_ids actually present in retrieved context.
            if spec["card_id"] in retrieved_ids:
                citations = [spec["card_id"]]

        cqs = list(dict.fromkeys(spec["cqs"]))
        if spec["urgency"] == "ER Now":
            cqs = []
        elif spec["slice"] == "ambiguous_clarifying" and len(cqs) == 3 and idx % 2 == 0:
            # Balanced mix of 2 and 3 clarifying questions on ambiguous complaints.
            cqs = cqs[:2]
        elif (
            spec["slice"] in ("morning_vet_non_er", "mild_home_monitor")
            and not cqs
            and idx % 2 == 0
            and not fid.startswith("sft_hm_p")
            and fid != "sft_hm_norm_01"
        ):
            # Give ~50% of non-preventive Morning Vet / Home Monitor rows 2 concise questions.
            if spec["slice"] == "morning_vet_non_er":
                cqs = [
                    "Is your cat breathing normally with a closed mouth and pink gums?",
                    "When did you first notice this sign, and is your cat eating and using the litter box?",
                ]
            else:
                cqs = [
                    "Is your cat eating, drinking, and using the litter box normally?",
                    "Have any other symptoms such as repeated vomiting or lethargy appeared?",
                ]

        triage = _make_triage(
            urgency=spec["urgency"],
            layer1_triggered=False,
            trigger_reason=spec["trigger_reason"],
            immediate_action=spec["immediate_action"],
            safe_steps_tonight=spec["safe_steps"],
            what_not_to_do=spec["donts"],
            clarifying_questions=cqs,
            citations=citations,
            complaint=prompt,
            confirmed_exposure=spec["confirmed_exposure"],
            substance=spec["substance"],
            bring_packaging=spec["bring_packaging"],
            medications_given=spec["meds_given"],
            questions_for_vet=spec["vet_qs"],
        )
        validator.validate(triage)

        built_rows.append(
            {
                "id": f"nv_sft_{idx:03d}",
                "family_id": fid,
                "slice": spec["slice"],
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                    {
                        "role": "assistant",
                        "content": json.dumps(triage, ensure_ascii=False, separators=(",", ":")),
                    },
                ],
            }
        )

    # Deterministic stratified split by family_id within each slice (seed 42)
    rng = random.Random(seed)
    by_slice_families: dict[str, list[str]] = defaultdict(list)
    seen_fid: set[str] = set()
    for r in built_rows:
        fid = r["family_id"]
        if fid not in seen_fid:
            seen_fid.add(fid)
            by_slice_families[r["slice"]].append(fid)

    val_families: set[str] = set()
    for slc in sorted(by_slice_families.keys()):
        fams = list(by_slice_families[slc])
        rng.shuffle(fams)
        n_val = max(1, round(len(fams) * val_ratio))
        val_families.update(fams[:n_val])

    train_rows = [r for r in built_rows if r["family_id"] not in val_families]
    val_rows = [r for r in built_rows if r["family_id"] in val_families]

    return train_rows, val_rows


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    lines = [json.dumps(r, ensure_ascii=False) for r in rows]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def main() -> int:
    train_rows, val_rows = build_dataset(seed=42, val_ratio=0.10)
    write_jsonl(TRAIN_PATH, train_rows)
    write_jsonl(VAL_PATH, val_rows)

    all_rows = train_rows + val_rows
    slice_counts = Counter(r["slice"] for r in all_rows)
    train_counts = Counter(r["slice"] for r in train_rows)
    val_counts = Counter(r["slice"] for r in val_rows)

    print(f"Built SFT dataset: total={len(all_rows)} | train={len(train_rows)} | val={len(val_rows)}")
    for slc in sorted(slice_counts.keys()):
        print(f"  - {slc:28s}: total={slice_counts[slc]:3d} (train={train_counts[slc]:2d}, val={val_counts[slc]:2d})")
    print(f"Wrote {TRAIN_PATH.name} and {VAL_PATH.name} (BOM-free UTF-8, LF).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
