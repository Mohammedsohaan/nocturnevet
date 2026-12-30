"""Separate memory-safe export: LoRA -> merged_16bit -> Q4_K_M & Q8_0 GGUFs.

Runs in a fresh Python process so 16 GB system RAM stays safe.
NEVER uses merged_4bit_forced.
"""

from __future__ import annotations

import gc
import json
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("HF_HOME", str(REPO_ROOT / "artifacts" / "hf_cache"))

import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

REPO_ROOT = Path(__file__).resolve().parents[1]
BASE_MODEL = "Qwen/Qwen3-4B"
ADAPTER_DIR = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-lora"
MERGED_DIR = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-merged16"
F16_GGUF = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-f16.gguf"
Q4_GGUF = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-Q4_K_M.gguf"
Q8_GGUF = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-Q8_0.gguf"
LLAMA_DIR = REPO_ROOT / "artifacts" / "tools" / "llama_cpp"


def merge_16bit() -> None:
    if (MERGED_DIR / "config.json").exists() and list(MERGED_DIR.glob("*.safetensors")):
        print(f"merged_16bit already exists at {MERGED_DIR}, skipping merge.", flush=True)
        return

    print(f"Loading base model {BASE_MODEL} in BF16 on CPU (low_cpu_mem_usage=True)...", flush=True)
    tokenizer = AutoTokenizer.from_pretrained(str(ADAPTER_DIR), trust_remote_code=False)
    base_model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        dtype=torch.bfloat16,
        device_map="cpu",
        low_cpu_mem_usage=True,
        use_kernels=False,
        trust_remote_code=False,
        local_files_only=True,
    )

    print(f"Loading and merging LoRA adapter from {ADAPTER_DIR}...", flush=True)
    peft_model = PeftModel.from_pretrained(base_model, str(ADAPTER_DIR), device_map="cpu")
    merged = peft_model.merge_and_unload()

    MERGED_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Saving merged_16bit safetensors to {MERGED_DIR}...", flush=True)
    merged.save_pretrained(str(MERGED_DIR), safe_serialization=True, max_shard_size="2GB")
    tokenizer.save_pretrained(str(MERGED_DIR))
    del merged, peft_model, base_model
    gc.collect()
    print("PASS: merged_16bit saved cleanly and CPU RAM released.", flush=True)


def convert_and_quantize() -> None:
    convert_script = REPO_ROOT / "artifacts" / "tools" / "llama_cpp_src" / "convert_hf_to_gguf.py"
    quantize_bin = next(LLAMA_DIR.rglob("llama-quantize.exe"), None)

    if not convert_script.exists():
        print(f"ERROR: Missing {convert_script}. Download convert_hf_to_gguf.py first.", file=sys.stderr)
        sys.exit(2)
    if quantize_bin is None or not quantize_bin.exists():
        print(f"ERROR: Missing llama-quantize.exe under {LLAMA_DIR}.", file=sys.stderr)
        sys.exit(2)

    if not F16_GGUF.exists():
        print(f"Converting merged_16bit -> {F16_GGUF.name} (f16)...", flush=True)
        subprocess.run(
            [
                sys.executable,
                str(convert_script),
                str(MERGED_DIR),
                "--outfile",
                str(F16_GGUF),
                "--outtype",
                "f16",
            ],
            check=True,
        )

    for target_path, qtype in ((Q4_GGUF, "Q4_K_M"), (Q8_GGUF, "Q8_0")):
        print(f"Quantizing {F16_GGUF.name} -> {target_path.name} ({qtype})...", flush=True)
        subprocess.run([str(quantize_bin), str(F16_GGUF), str(target_path), qtype], check=True)
        size_mb = target_path.stat().st_size / (1024 * 1024)
        size_gb = size_mb / 1024.0
        print(f"PASS: {target_path.name} -> {size_mb:.1f} MiB ({size_gb:.2f} GiB)", flush=True)

    # Clean up temporary f16 GGUF to keep disk spacious
    if Q4_GGUF.exists() and Q8_GGUF.exists() and F16_GGUF.exists():
        F16_GGUF.unlink()
        print(f"Removed temporary {F16_GGUF.name}.", flush=True)

    summary = {
        "merged_16bit_dir": str(MERGED_DIR),
        "q4_k_m_bytes": Q4_GGUF.stat().st_size,
        "q8_0_bytes": Q8_GGUF.stat().st_size,
    }
    (REPO_ROOT / "artifacts" / "export_summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n"
    )


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode == "merge":
        merge_16bit()
    elif mode == "gguf":
        convert_and_quantize()
    elif mode == "all":
        # Run merge and GGUF conversion in SEPARATE subprocesses so the OS
        # reclaims 100% of the ~8 GB BF16 merge RAM before conversion starts.
        subprocess.run([sys.executable, str(Path(__file__).resolve()), "merge"], check=True)
        subprocess.run([sys.executable, str(Path(__file__).resolve()), "gguf"], check=True)
    else:
        print(f"ERROR: Unknown mode {mode!r} (expected: all | merge | gguf)", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
