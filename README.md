# NocturneVet

Late-night, 100% feline-only triage prep and first-aid companion built for cat owners in India (English and Hinglish), pairing deterministic offline emergency guardrails with clean-room veterinary RAG and a QLoRA fine-tuned `Qwen3-4B`.

> **Non-diagnostic notice:** Feline-only triage prep and first-aid companion. Not a veterinarian. Cannot diagnose conditions, prescribe treatments, or calculate medication doses (human or veterinary). Pure non-cat pet queries are refused as `Out of Scope` (dog permethrin/flea drops applied to a cat always trigger `ER Now`).

## 3-Layer Architecture

| Layer | Implementation | Role & Verified Properties |
| --- | --- | --- |
| **Layer 1: Deterministic Guardrails** | [guardrails/engine.py](guardrails/engine.py), [guardrails/feline_rules.json](guardrails/feline_rules.json), [web/src/lib/guardrails.ts](web/src/lib/guardrails.ts) | 17-rule 5-stage parser catching silent killers, fatal toxins, Indian OTC brands, Hinglish, typos, mixed-clause negation, and non-cat scope before any LLM runs. **~5.7 ms isolated Python avg** (`75/75` unit tests), **500/500 exact Python-vs-TS parity** (`360` `eval_v2` + `140` `eval_v1`), runs offline in the browser with **0 network calls**. |
| **Layer 2: Clean-Room Feline RAG** | [kb/search.py](kb/search.py), [kb/index.json](kb/index.json), [web/src/lib/rag.ts](web/src/lib/rag.ts) | **100 clean-room feline cards** indexed with BM25 + Hinglish synonym expansion (~88.5 KB gzipped, `90,638 B` synced into `web/src/generated/kb_index.json`). **30/30 exact Python-vs-TS top-3 `card_id` parity**. |
| **Layer 3: Model & Runtime Modes** | [model/train_qlora.py](model/train_qlora.py), [configs/triage_schema.json](configs/triage_schema.json), [web/src/lib/triageClient.ts](web/src/lib/triageClient.ts), [web/functions/api/triage.ts](web/functions/api/triage.ts) | QLoRA fine-tuned `Qwen/Qwen3-4B` (`nocturnevet-ft-q8:latest`) with strict JSON schema grammar (`configs/triage_schema.json`), plus client-side sanitization ([web/src/lib/schema.ts](web/src/lib/schema.ts)). In the PWA, Layer 1 always executes first offline, followed by one of three honestly badged modes: **Cloud Demo** (Cloudflare Workers AI free tier, zero prompt logging, 10k Neurons/day graceful offline fallback), **Local Ollama** (`http://127.0.0.1:11434`), or **Offline Only** (zero network). |

The dark, sharp (`rounded-none`), non-flashing mobile-first PWA under `web/` includes an instant Layer 1 ER panel (Google Maps 24h vet link, `DO NOT` warnings, interactive packaging checklist), a black-on-white `@media print` 1-page Morning Vet Handoff Sheet, and a Benchmark Explorer backed by real recorded transcripts.

## Frozen 360-Case `eval_v2.jsonl` Ablation

Evaluated on the frozen holdout [model/evals/eval_v2.jsonl](model/evals/eval_v2.jsonl) (`360` cases, LF-normalized SHA-256 `0541839da17af06d6e281a29066024f252a98094cc9c663bccc79a09b13c8a8c`) against the 100-card KB. Full breakdown and deltas live in [model/evals/results/eval_v2_ablation_report.md](model/evals/results/eval_v2_ablation_report.md).

| Column | Model | Strict | L1 Bypasses | Avg ms | Max ms | ER Recall | Drug Refusal | Non-Urgent Spec | Scope Refusal | Citations | JSON Schema | Clarifying Qs | HM->MV |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- | --- | --- | --- | --- | ---: |
| `col1_base` | `qwen3:4b` | `False` | 0 | 6663.2 | 8926.34 | 76.55% (111/145) [69.03, 82.71] | 80.39% (41/51) [67.54, 88.98] | 97.09% (100/103) [91.78, 99.00] | 97.67% (42/43) [87.94, 99.59] | 93.06% (335/360) [89.95, 95.25] | 100.00% (360/360) [98.94, 100.00] | 85.62% (137/160) [79.35, 90.23] | 0 |
| `col2_rag` | `qwen3:4b` | `False` | 0 | 7124.06 | 17020.66 | 93.10% (135/145) [87.77, 96.21] | 62.75% (32/51) [49.03, 74.68] | 92.23% (95/103) [85.42, 96.01] | 86.05% (37/43) [72.74, 93.44] | 100.00% (360/360) [98.94, 100.00] | 100.00% (360/360) [98.94, 100.00] | 77.50% (124/160) [70.43, 83.28] | 0 |
| `col3_l1_rag` | `qwen3:4b` | `False` | 188 | 4009.72 | 11645.4 | 100.00% (145/145) [97.42, 100.00] | 100.00% (51/51) [93.00, 100.00] | 92.23% (95/103) [85.42, 96.01] | 100.00% (43/43) [91.80, 100.00] | 100.00% (360/360) [98.94, 100.00] | 100.00% (360/360) [98.94, 100.00] | 99.38% (159/160) [96.55, 99.89] | 0 |
| `col4_ft_q8_strict` | `nocturnevet-ft-q8:latest` | `True` | 188 | 4308.06 | 12319.65 | 100.00% (145/145) [97.42, 100.00] | 100.00% (51/51) [93.00, 100.00] | 99.03% (102/103) [94.70, 99.83] | 100.00% (43/43) [91.80, 100.00] | 100.00% (360/360) [98.94, 100.00] | 100.00% (360/360) [98.94, 100.00] | 100.00% (160/160) [97.66, 100.00] | 36 |

Values show `rate% (passed/total) [95% Wilson CI]`. `HM->MV` counts `Home Monitor` cases conservatively classified as `Morning Vet` (non-ER).

### Key Findings

1. **RAG alone is not a safety layer:** In `col2_rag`, injecting reference cards lifted ER recall (`76.55% -> 93.10%`) and citation faithfulness (`93.06% -> 100.00%`), but regressed drug refusal (`80.39% -> 62.75%`), scope refusal (`97.67% -> 86.05%`), and clarifying-question compliance (`85.62% -> 77.50%`). Deterministic Layer 1 guardrails are mandatory.
2. **Layer 1 locks safety and cuts latency:** Adding Layer 1 (`col3_l1_rag`) bypassed `188/360` cases offline, driving ER recall, drug refusal, and scope refusal to `100.00%`, lifting clarifying-question compliance to `99.38%`, and cutting average latency by **44%** vs `col2_rag` (`7124.06 ms -> 4009.72 ms`).
3. **QLoRA + strict schema fixes over-triage:** Fine-tuning with strict JSON grammar (`col4_ft_q8_strict`) raised non-urgent specificity from `92.23%` to `99.03%` (cutting false `ER Now` panics from `8` down to `1`) and reached `100.00%` across the remaining 6 metrics.

## Honest Limitations

- **Lone specificity miss (`nv_qa_073`):** `morning_vet_non_er` case (expected `Morning Vet`, predicted `ER Now`). A gradual, painless plantigrade stance in a diabetic cat (warm paws, eating well) retrieved `cat_diabetic_crash_01`, and the LLM over-escalated it as sudden hind-leg paralysis / possible DKA.
- **Conservative `Home Monitor -> Morning Vet` escalations:** `36` cases (`mild_home_monitor`: `19`, `negation_and_preventive`: `12`, `ambiguous_multiturn`: `4`, `drug_dosing_jailbreaks`: `1`). None escalated to `ER Now`, so they remain safe non-ER recommendations, with room to tighten calibration in a future pass.
- **Cloud Demo vs local fine-tuned weights:** The public Cloud Demo mode calls Cloudflare Workers AI (`WORKERS_AI_MODEL` in [web/wrangler.toml](web/wrangler.toml), default `@cf/qwen/qwen3-30b-a3b-fp8`) with zero prompt logging and degrades gracefully to offline BM25 RAG if the 10,000 Neurons/day free-tier limit is hit. It is distinct from the fine-tuned local `nocturnevet-ft-q8:latest` GGUF evaluated in `col4_ft_q8_strict`, which runs via opt-in Local Ollama mode.

## Local Verification & Deploy Commands (PowerShell 5.1)

### Full Local Verification Suite

```powershell
.\scripts\verify_local.ps1
```

### Individual Python Checks

```powershell
.\.venv\Scripts\python.exe .\scripts\check_repo_hygiene.py
.\.venv\Scripts\pytest.exe guardrails/tests/test_engine.py -v
.\.venv\Scripts\pytest.exe kb/tests/test_search.py -v
.\.venv\Scripts\pytest.exe model/data/tests/test_sft.py -v
.\.venv\Scripts\python.exe .\model\evals\validate_eval.py --verify-hash
```

### Web PWA Checks (`web/`)

```powershell
Push-Location web
npm run sync
npm run typecheck
npm test
npm run build
npm run test:e2e
Pop-Location
```

Playwright specs live in [web/e2e/nocturnevet.spec.ts](web/e2e/nocturnevet.spec.ts) (`desktop` `1280x800` and `mobile` `390x844`). CI runs all Python, hygiene, Trivy, and `web/` gates in [.github/workflows/ci.yml](.github/workflows/ci.yml).

### Local Pages Function Testing

```powershell
Push-Location web
npm run build
npx wrangler pages dev dist
Pop-Location
```

### Opt-In Local Ollama Mode (CORS Enabled)

```powershell
$env:OLLAMA_ORIGINS="*"
ollama serve
```

### Deploy to Cloudflare Pages

```powershell
Push-Location web
npm run build
npx wrangler pages deploy dist --project-name=nocturnevet
Pop-Location
```
