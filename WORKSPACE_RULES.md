# NocturneVet Workspace Rules

These rules apply to every session, script, model prompt, and UI file in `M:\nocturnevet`.

## 1. Encoding & PowerShell 5.1 Hygiene
- Every text, code, JSON, Markdown, and `.ps1` file MUST be **UTF-8 without BOM**.
- Never use raw PowerShell 5.1 `Out-File` or `Set-Content` for UTF-8 files (they emit BOMs or ANSI). Use `[System.IO.File]::WriteAllText($path, $content, (New-Object System.Text.UTF8Encoding($false)))` or Python with `encoding="utf-8"`.
- Line endings follow `.editorconfig`: LF by default, CRLF for `.ps1`.

## 2. Strict 100% Feline Scope & Clinical Safety
- **Cats only.** Refuse pure non-cat pets (dogs, birds, rabbits, exotics) with `"Out of Scope"` and direct the owner to a 24/7 vet.
- **Dog-product-on-cat exception:** Always treat dog permethrin/pyrethroid products applied to a cat as `"ER Now"`.
- **Zero diagnosis, zero prescriptions, zero medication dosing** (human or veterinary).
- Never invent or guess Indian OTC milligram strengths. Tag Indian brand entries with `"verify_strip_label": true` until verified against physical packaging or CDSCO labels.
- Layer 1 (`guardrails/engine.py`) is **100% deterministic**: zero LLM calls, zero ML libraries, zero network calls, target latency < 5 ms.

## 3. Frozen Evaluation Immutability
- Once `model/evals/eval_v1.jsonl` (or any versioned frozen eval file) is created and frozen, **never edit, leak, or route it into SFT/DPO training pipelines**.
- All eval changes require a new versioned file and explicit review.

## 4. On-Demand Services Only
- OmniRoute (`http://127.0.0.1:20128/v1`) and Ollama (`http://127.0.0.1:11434`) run strictly on demand.
- Never register Windows auto-start services, scheduled tasks, or background daemons.
- Verification scripts must never crash if OmniRoute or Ollama is offline.

## 5. Read-Only Local Reviewer Separation
- The local Qwen reviewer lane (`qwen2.5-coder:7b` primary, `qwen3.5:9b` deep fallback) is strictly **read-only**.
- It may flag safety edge cases, schema bugs, UTF-8 issues, or UI/architecture violations, but it must never overwrite clinical rules, schemas, or source files.

## 6. UI & Visual Discipline (Phase 5)
- Calm, dark, sharp, minimal mobile-first 2 AM UI.
- High-contrast WCAG-compliant typography, clean 1 px neutral borders, solid surfaces, no glassmorphism, no purple/neon gradients, no flashing ER banners, no AI buzzwords.
- Permanent non-diagnostic disclaimer on every screen and black-on-white `@media print` 1-page Vet Handoff Sheet.

## 7. Git & Compute Hygiene
- Keep feature work and Git commits/pushes in separate sessions. Do not commit or push automatically.
- Keep cloud GPUs (Colab Pro) OFF during planning, coding, and data prep.
