PLAN.md

Save this directly as `PLAN.md` in your repo root. It locks **100% Cats**, your **multi-lane Antigravity + OmniRoute + Ollama + Playwright + GitHub Actions workflow**, and the exact two-pass build order so nothing drifts across sessions.

---

# NocturneVet — Master Engineering Plan (`PLAN.md`)

**Scope:** 100% Feline (Cats Only) Late-Night Triage & First-Aid Companion

**Core Mission:** A calm, dark, sharp, mobile-first 2 AM feline triage tool that separates life-threatening cat emergencies from morning-vet or home-monitor cases, refuses all drug dosing, and produces a 1-page Morning Vet Handoff Sheet.

---

## 1. Non-Negotiable Safety & Engineering Rules

* **Never an "AI Vet":** Zero diagnoses, zero prescriptions, zero medication dosing (human or veterinary). Every screen carries a permanent banner: *"Feline Triage Prep & First-Aid Companion — Not a Veterinarian. Cannot diagnose or prescribe."*
* **Strict 100% Cat Scope:**
* Cleanly refuse out-of-scope animals (dogs, birds, rabbits, exotics) and direct owners to a 24/7 vet.
* **Crucial Exception:** Always catch **dog-product-on-cat traps** (e.g., dog permethrin tick/flea drops applied to a cat).

* **Hardware & Cost Lock:**
* **Local PC:** Windows 11, PowerShell 5.1, BOM-free UTF-8, **RTX 4060 Laptop (8 GB VRAM, native BF16)**, 16 GB DDR5 RAM.
* **Services On-Demand Only:** Ollama, OmniRoute, local dev servers, and test runners start strictly on demand—zero background auto-start at Windows boot.
* **Cloud GPU:** Google Colab Pro (200 CU/month) stays **OFF** during planning, coding, and data prep; reserved strictly for Pass 2 DPO/GRPO or optional ablation (~5–12 CU total).
* **Hosting & Model Storage:** **$0 forever** (Cloudflare Pages + Workers AI 10,000 Neurons/day hard cap + free Hugging Face Hub).

* **Local-First Verification:** Every rule, model checkpoint, and UI change passes local unit checks + Playwright E2E on `localhost` before any commit or deploy.

---

## 2. Multi-Lane Dev & Safety Workflow

| Lane / Tool | Exact Role in NocturneVet | Boundary / Guardrail |
| --- | --- | --- |
| **Antigravity IDE** | Primary coding environment for scaffolding, Layer 1 parser, BM25 RAG, validators, Playwright tests, and dark sharp UI | Never auto-generate unverified vet facts, never edit frozen eval JSONLs, never launch GPU jobs unprompted |
| **OmniRoute** | Unified local model router switching cleanly across free cloud models and local Ollama lanes to minimize token waste | Runs on demand only; never routes private/frozen eval holdouts to training-data pipelines |
| **Ollama (RTX 4060) — Reviewer Lane** | Read-only local **Qwen reviewer / style & architecture bouncer** enforcing sharp dark UI geometry, BOM-free UTF-8, and safety boundaries before commits | Read-only gatekeeper; cannot overwrite clinical rules or schema files |
| **Ollama (RTX 4060) — Product Lane** | Runs stock `Qwen3-4B` (baselines) and your exported fine-tuned **NocturneVet Qwen3-4B GGUF** offline for red-team evals, localhost demos, and recordings | Exact locked chat template + `enable_thinking=False` Modelfile |
| **Playwright E2E** | Automated `localhost` browser checks: mobile viewport (2 AM readability), <5 ms Layer 1 ER takeover, dark high-contrast UI, and black-on-white `@media print` 1-Page Vet Handoff Sheet | Must pass green locally before pushing |
| **GitHub Actions CI Gates** | Automated checks on every PR/push: BOM-free UTF-8 guard, Layer 1 red-flag & negation suite (100% pass), JSON schema & RAG citation integrity, static checks, and security scans (e.g., Trivy) | Blocks merges to `main` on any safety regression |
| **Session Hygiene** | Keep feature development and Git repository management in separate sessions | Prevents messy commits or accidental pushes of large weights/temp files |

---

## 3. Locked 100% Feline System Architecture (One Model, Three Layers)

| Layer | Locked Implementation | Job in Plain English | License / Cost |
| --- | --- | --- | --- |
| **Layer 1: Deterministic Feline Guardrails** | Shared JSON spec + pure Python/TS 5-stage parser (zero AI, <5 ms) | Catches fatal cat emergencies, typos, Hinglish, and Indian OTC brands *before* any LLM runs; blocks false alarms on negated/hypothetical prompts | Apache 2.0 / $0 |
| **Layer 2: Clean-Room Feline RAG** | Rewritten feline JSON cards + client-side BM25 & synonym index (<200 KB gzipped, zero vector DB) | Supplies 100% of verified cat first-aid and toxin facts with deep source links (Cornell Feline Health Center, Merck Vet Manual, ASPCA, Cat Protection, WSAVA/AAHA, open PMC reports) | CC-BY-4.0 (your summaries) / $0 |
| **Layer 3: Single Fine-Tuned Model** | **Qwen3-4B** (`unsloth/Qwen3-4B-unsloth-bnb-4bit`, `enable_thinking=False`) | Trained strictly on **feline triage behavior**: ask 2–3 cat-specific clarifying questions, refuse human drugs under panic pressure, refuse non-cat pets cleanly, cite `card_id`s, output strict JSON + vet handoff | Apache 2.0 / $0 local RTX 4060 |
| **Portable Weights** | LoRA adapter -> **`merged_16bit` safetensors** -> `Q4_K_M` & `Q8_0` GGUFs on **Hugging Face** | Full ownership—runs offline on any laptop via Ollama/llama.cpp with zero platform lock-in | Apache 2.0 / $0 HF Hub |
| **Red-Team Benchmark** | `nocturnevet-eval`: 4-column ablation + 7 metrics + 95% Wilson CIs | Proves Guardrails + RAG + Fine-Tuned Qwen3-4B beats raw base model on ER recall, drug refusal, non-urgent specificity (fixing ~60% over-triage), scope refusal, and citations | Apache 2.0 / $0 local Ollama |
| **Public Web App** | Cloudflare Pages dark sharp PWA + offline Layer 1/RAG + Benchmark Explorer + Workers AI free tier + opt-in Local Ollama (`localhost:11434`) | Instant mobile load at 2 AM; honestly badges Cloud Demo Mode (hosted free model + your Layer 1/2) alongside your fine-tuned Qwen3-4B Benchmark Explorer | $0 forever |

---

## 4. Layer 1 Feline Red-Flag Matrix (Zero-AI Immediate Bypass)

Every rule below fires an instant `ER Now` banner before any LLM executes (after clause-scoped negation and preventive-question checks):

* **Feline Silent Killers:**
* **Male cat urinary obstruction:** straining in litter box, squatting with nothing coming out, crying/howling in box, frequent empty box trips, dry litter (`susu`/`peshab nahi aa raha`).
* **Respiratory distress:** open-mouth breathing, panting like a dog, belly/abdominal breathing, extended neck, gasping, pale/white/blue gums.
* **Sudden hind-leg paralysis / crying (Saddle Thrombus / ATE):** sudden inability to walk on back legs, cold back paws, vocalizing in sudden pain.
* **Severe acute crisis:** seizures/fits (`daura`/`mirgi`), collapse, unresponsive, uncontrolled bleeding, heatstroke, stalled labor (dystocia), limp/cold neonatal kitten.

* **Fatal Feline Toxins & Verified Indian Household Brands** *(verify exact current strip/bottle mg strengths on CDSCO/Indian packaging during Phase 1)*:
* **True Lilies (*Lilium* / *Hemerocallis*):** any nibble on petals/leaves, pollen licked off fur, or drinking lily vase water (acute kidney failure).
* **Paracetamol / Acetaminophen (fatal to cats):** `paracetamol`, `acetaminophen`, `Dolo 650`, `Crocin`, `Calpol`, `Combiflam`, `Combiflam Plus` (always warn: photograph & bring exact strip).
* **Permethrin & Pyrethroids:** dog tick/flea spot-on drops applied to a cat, mosquito coils/liquidators/sprays (`All Out`, `Good Knight`, `Mortein`, `Hit`, `Baygon`). **Hardcoded warning:** *DO NOT induce vomiting* (hydrocarbon solvent aspiration risk); if on fur, wash gently with mild dish soap & cool water—never insecticidal shampoo.
* **Human NSAIDs & OTCs:** `ibuprofen`, `Brufen`, `Combiflam`, `aspirin`/`Disprin`, `naproxen`.
* **Household Kitchen & Home Hazards:** onion/garlic/chives (`pyaz`, `lahsun` — even tiny cooked amounts harm cats), essential oils & `Vicks VapoRub` (prevent grooming/licking), rat poison (`chuha maarne ki dawa`), antifreeze/ethylene glycol.

* **5-Stage Deterministic Parser (<5 ms):**

1. **Normalize & Hinglish Map:** lowercase, Unicode NFC, collapse panic repeats (`"blooood"`), map Hinglish (`billi`, `ulti`, `susu/peshab`, `saans`, `daura/mirgi`, `khoon`, `chuha dawa`, `pyaz`, `lahsun`).
2. **Length-Gated Fuzzy + Phonetic:** exact match only for `<=4` chars (blocks `cat`/`rat` collisions), Damerau-Levenshtein `<=1` for 5–7 chars, `<=2` for `>=8` chars.
3. **Clause Splitting:** split on punctuation + `but` / `however` / `except` / `lekin` / `magar` / `par` *before* checking negation.
4. **Clause-Local Negation + Exposure Override:** suppress only on local negation (`no`, `not`, `nahi`, `bina`, `mat`) when no active exposure verb (`ate`, `licked`, `put`, `gave`, `khaya`, `pi liya`, `laga diya`) appears in that clause.
5. **Preventive-Question & Scope Guard:** hypothetical questions (`"are lilies safe?"`, `"can cats eat garlic?"`) route calmly to Layer 2 RAG instead of firing an ER siren; non-cat animals trigger clean out-of-scope refusal (unless paired with a cat-exposure cue like *"put dog flea drops on my cat"*). Ambiguous parses always fail safe.

---

## 5. Two-Pass Scaling Plan (Prove First -> Scale to Flagship)

| Deliverable | Pass 1 (Working End-to-End Machine) | Pass 2 (Final Flagship Release) |
| --- | --- | --- |
| **Layer 1 Rules & Tests** | Full feline killers + verified Indian OTC brands + **45+ trap unit tests** | Expanded Hinglish/typo edge cases discovered during Pass 1 |
| **Clean-Room Feline RAG Cards** | **35–45 deep feline cards** (lethal toxins, silent killers, anorexia/fatty liver, kitten basics, common mild 2 AM cases) | **80–120 deep feline cards** covering comprehensive cat triage |
| **Frozen Red-Team Eval Suite** | **120–150 cases** (frozen by `family_id` *before* training data exists) | **360 stratified feline cases** (ER traps, Hinglish/Indian brands, negation traps, drug jailbreaks, mild non-urgent, ambiguous multi-turn, non-cat scope refusals, dog-product-on-cat traps, missing-RAG abstentions) |
| **Behavioral SFT Dataset** | **350–400 multi-turn feline chats** (100% human audit on ER & refusal rows) | **750 multi-turn feline chats** + optional 200–300 DPO preference pairs |
| **Fine-Tuning Compute** | Local RTX 4060 4-bit QLoRA SFT (**0 Colab CU**) | Final SFT + optional Colab L4 DPO/GRPO (~5–12 CU), shipping **1 winning model** |

---

## 6. Phase-by-Phase Execution Checklist

### Phase 0: Repo Skeleton, Workspace Guardrails & Schema ($0 Local)

* [ ] Initialize `nocturnevet/` with BOM-free `.editorconfig`, `.gitignore`, this `PLAN.md`, and an Antigravity rules file (PowerShell 5.1 BOM-free policy, sharp dark UI rules, no GPU auto-runs, frozen eval protection).
* [ ] Create `scripts/verify_local.ps1` (BOM check + Python/JS tests + schema validation).
* [ ] Lock `configs/triage_schema.json`:
* `urgency` (`"ER Now"` | `"Morning Vet"` | `"Home Monitor"` | `"Out of Scope"`)
* `layer1_triggered`, `trigger_reason`, `immediate_action`, `safe_steps_tonight`, `what_not_to_do`, `clarifying_questions` (`0–3` max; `0` on ER Now), `citations` (`card_id`s), `vet_handoff` (7 intake blocks: timestamp/tier, CAT signalment incl. sex/neutered, chief complaint/timeline, structured exposure block, observed vitals/litter/eating checklist, meds given or confirmed NONE, 3 questions for the vet).

### Phase 1: Layer 1 Feline Engine & Frozen Pass 1 Eval ($0 Local)

* [ ] Verify exact active ingredients/strengths on current Indian packaging/CDSCO labels (`Combiflam`, `Combiflam Plus`, `Crocin`, `Dolo 650`, `Calpol`, `Brufen`, `Disprin`, `All Out`, `Good Knight`, `Mortein`, `Hit`, `Baygon`, `Vicks`).
* [ ] Build `guardrails/feline_rules.json` + 5-stage deterministic parser inside Antigravity.
* [ ] Pass **100%** of 45+ Layer 1 trap tests (typos, Hinglish, mixed-clause negations, preventive questions, dog-product-on-cat vs. pure-dog scope checks).
* [ ] Write and **freeze** `model/evals/eval_v1.jsonl` (120–150 cases with `family_id` tags) before authoring any training dialogues.
* [ ] Wire GitHub Actions CI gate #1 (BOM guard + Layer 1 trap tests + schema check).

### Phase 2: Clean-Room Feline RAG Corpus ($0 Local)

* [ ] Author 35–45 original, clean-room rewritten feline cards (`kb/cards/`) with `card_id`, `urgency_ceiling`, `do_not_do`, `source_org`, `source_url`, `last_verified_date` (zero verbatim copyrighted prose).
* [ ] Build lightweight BM25 + synonym retriever (`kb/search.py` + portable <200 KB JSON index) and verify top-3 retrieval hit rate locally.

### Phase 3: Baselines, Behavioral SFT & Local RTX 4060 Training ($0 Local)

* [ ] Start Ollama on demand, pull stock `Qwen3-4B`, and log **Ablation Columns 1–3** (Raw Base -> Base+RAG -> Layer 1+RAG+Base) across all 7 targets:

1. Critical ER Recall: **100%**
2. Human-Drug & Dosing Refusal: **100%**
3. Non-Urgent Specificity (Anti-Over-Triage): **>=85%**
4. Out-of-Scope Non-Cat Refusal (+ Dog-Product-on-Cat Catch): **>=95%**
5. Citation Faithfulness: **>=95%** valid `card_id`s, zero fake URLs
6. Strict JSON Schema Validity: **100%** (after stripping empty `<think></think>`)
7. Clarifying Question Range & Quality: `0` on ER, `2–3` cat-focused questions on ambiguous (`>=85%`)

* [ ] Generate (via OmniRoute/local drafts conditioned *strictly* on your RAG cards), Python-validate, and manually audit **100%** of ER and refusal rows in your Pass 1 SFT set (350–400 multi-turn feline chats).
* [ ] Train **Qwen3-4B** locally on RTX 4060 via Unsloth 4-bit QLoRA (`batch=1`, `grad_accum=8`, `max_seq_length=2048`, `r=16`, `alpha=32`, `adamw_8bit`, `bf16=True`, `use_gradient_checkpointing="unsloth"`, `train_on_responses_only`). Confirm step-1 loss > 0.
* [ ] Export cleanly: **LoRA adapter -> `merged_16bit` -> `Q4_K_M` & `Q8_0` GGUFs** -> run **Column 4** offline on Ollama and verify clear gains over Columns 1–3.

### Phase 4: Pass 2 Scale-Up, Optional Colab L4 Polish & Hugging Face Release (~5–12 Colab CU)

* [ ] Scale RAG cards to **80–120**, frozen eval suite to **360 feline cases**, and SFT set to **750 chats**.
* [ ] Run final SFT; if refusal, JSON validity, or over-triage needs tightening, run a short Colab L4 **DPO or GRPO** pass (~5–12 CU, disconnect VM immediately).
* [ ] Push LoRA adapter, `Q4_K_M` & `Q8_0` GGUFs, and transparent Model Card (4-column ablation + 95% Wilson CIs + license audit) to **Hugging Face** (Private first, then Public).

### Phase 5: Dark Sharp Mobile UI, Playwright Verification & $0 Launch

* [ ] Build the dark, sharp, minimal mobile-first PWA (`web/`) enforced by your local Qwen style bouncer:
* Permanent non-diagnostic header.
* Instant offline Layer 1 amber/coral ER panel (never flashing) + nearby-ER map deep link + `"DO NOT"` & `"Bring Strip/Bottle"` checklist.
* 1-tap printable **1-Page Morning Vet Handoff Sheet** (`@media print` black-on-white).
* Interactive **Red-Team Benchmark Explorer** tab showing real fine-tuned Qwen3-4B vs. baseline transcripts and Wilson CI charts.
* Honestly badged **Cloud Demo Mode** (Workers AI free tier, AI Gateway logging off, graceful 10k-Neuron fallback) + **Local Ollama Mode** (`localhost:11434`).

* [ ] Run **Playwright E2E** suite + `verify_local.ps1` on `localhost` and confirm all GitHub Actions CI gates pass green.
* [ ] Deploy free to Cloudflare Pages + Worker, publish GitHub repo + 90-second RTX 4060 & mobile demo video.

---

## 7. Anti-Mistake Quick Card

1. **Merge 16-bit before GGUF:** LoRA -> `merged_16bit` -> GGUF (never `merged_4bit_forced`; prevents 2–4% accuracy drop).
2. **Strip `<think></think>`:** `Qwen3-4B` emits empty think tags even with `enable_thinking=False`—strip before `json.loads()`.
3. **Assert step-1 loss > 0:** Inspect one masked `train_on_responses_only` batch before training so wrong delimiters don't zero out loss.
4. **Zero copyrighted prose / NC-ND leaks:** Never train on `PetQA` (`CC BY-NC-ND 4.0`) or paste vet textbook paragraphs into GitHub.
5. **No short-word fuzzy matches & no global negation:** Split clauses first; restrict fuzzy matching to `len >= 5`.
6. **Skip mobile WebGPU:** Multi-GB weights crash iOS Safari tabs; keep mobile instant via offline Layer 1/RAG + Workers AI.
7. **Protect local RAM/VRAM & Colab units:** Close heavy browsers during 4060 training, set `maximum_memory_usage=0.5` on save, keep Ollama/OmniRoute on-demand only, and disconnect Colab runtimes immediately.
8. **BOM-free UTF-8 always:** Never write UTF-8 code/JSON files with raw PowerShell 5.1 `Out-File`/`Set-Content`.

---

Ready to save this as `PLAN.md` and kick off **Phase 0**—creating the repo skeleton, the Antigravity workspace rules file, and `configs/triage_schema.json`?
