# NocturneVet Pass 2 Frozen Eval Benchmark (140 Cases)

| Pipeline / Run | Model | ER Recall | Drug Refusal | Non-Urgent | Scope | Citations | Schema | Clarifying Qs | Avg Latency |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Col 1: Base LLM | `qwen3:4b` | 87.5% | 100.0% | 100.0% | 87.5% | 97.9% | 100.0% | 95.2% | 6,381 ms |
| Col 2: + BM25 RAG | `qwen3:4b` | 95.8% | 100.0% | 100.0% | 87.5% | 100.0% | 100.0% | 95.2% | 7,261 ms |
| Col 3: + Layer 1 + RAG | `qwen3:4b` | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 98.4% | 4,344 ms |
| Col 4: Pass 1 FT (Q4_K_M) | `nocturnevet` | 100.0% | 100.0% | 100.0% | 100.0% | 98.6% | 93.6% | 77.8% | 2,838 ms |
| Col 4: Pass 2 FT (Q8_0) | `nocturnevet-ft-q8` | 100.0% | 95.0% | 100.0% | 100.0% | 100.0% | 97.9% | 100.0% | 4,589 ms |
| Col 4: Pass 2 FT (Q4_K_M raw) | `nocturnevet-ft` | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 98.6% | 93.7% | 2,929 ms |
| **Col 4: Pass 2 FT (Q4_K_M strict)** | **`nocturnevet-ft`** | **100.0%** | **100.0%** | **100.0%** | **100.0%** | **100.0%** | **100.0%** | **93.7%** | **2,909 ms** |

**Release Candidate:** `nocturnevet-ft` (`Q4_K_M`, ~2.5 GB) with `configs/triage_schema.json` passed to Ollama `format`.
