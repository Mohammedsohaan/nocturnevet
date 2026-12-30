"""Memory-safe RTX 4060 (8 GB VRAM, BF16) QLoRA fine-tune for NocturneVet Qwen3-4B.

Clean pure-PyTorch loop (zero Trainer/v6 deprecation surprises):
  - 4-bit NF4 double-quant BF16 base model + gradient checkpointing
  - LoRA r=16, alpha=32, lora_dropout=0.05, target_modules=[q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj]
  - Response-only (-100 masked) cross-entropy projecting lm_head ONLY on
    unmasked tokens (stays ~4.5-5.8 GB VRAM on 8 GB RTX 4060 Laptop GPU!)
  - PagedAdamW8bit, cosine LR with warmup, eval_loss after every epoch with early stopping
  - Saves best LoRA adapter + tokenizer to artifacts/nocturnevet-qwen3-4b-lora/
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("HF_HOME", str(REPO_ROOT / "artifacts" / "hf_cache"))
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "max_split_size_mb:128")

import bitsandbytes as bnb
import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

TRAIN_PATH = REPO_ROOT / "model" / "data" / "sft_train.jsonl"
VAL_PATH = REPO_ROOT / "model" / "data" / "sft_val.jsonl"
ADAPTER_DIR = REPO_ROOT / "artifacts" / "nocturnevet-qwen3-4b-lora"
BASE_MODEL = "Qwen/Qwen3-4B"
MAX_SEQ_LENGTH = 2176


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            s = line.strip()
            if s:
                rows.append(json.loads(s))
    return rows


def tokenize_masked(rows: list[dict[str, Any]], tokenizer, max_length: int) -> list[dict[str, list[int]]]:
    items: list[dict[str, list[int]]] = []
    for row in rows:
        msgs = row["messages"]
        prompt_text = tokenizer.apply_chat_template(
            msgs[:2], tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
        full_text = tokenizer.apply_chat_template(
            msgs, tokenize=False, add_generation_prompt=False, enable_thinking=False
        )
        prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
        full_ids = tokenizer(full_text, add_special_tokens=False)["input_ids"]
        if len(full_ids) > max_length:
            raise ValueError(f"Row {row.get('id')} exceeds max_length {max_length}: {len(full_ids)}")
        mask_len = len(prompt_ids) if full_ids[: len(prompt_ids)] == prompt_ids else min(len(prompt_ids), len(full_ids) - 1)
        labels = [-100] * mask_len + full_ids[mask_len:]
        if not any(t != -100 for t in labels):
            raise ValueError(f"Row {row.get('id')} has zero unmasked tokens!")
        items.append({"input_ids": full_ids, "labels": labels})
    return items


def response_only_loss(peft_model, input_ids: torch.Tensor, labels: torch.Tensor) -> torch.Tensor:
    base = peft_model.get_base_model()
    out = base.model(input_ids=input_ids, use_cache=False)
    hidden = out.last_hidden_state[:, :-1, :]
    shift_labels = labels[:, 1:]
    mask = shift_labels != -100
    active_logits = base.lm_head(hidden[mask]).float()
    return torch.nn.functional.cross_entropy(active_logits, shift_labels[mask], reduction="mean")


def compute_lr(step: int, total_steps: int, warmup_steps: int, peak_lr: float) -> float:
    if step < warmup_steps:
        return peak_lr * (step + 1) / max(1, warmup_steps)
    progress = (step - warmup_steps) / max(1, total_steps - warmup_steps)
    return peak_lr * 0.5 * (1.0 + math.cos(math.pi * min(1.0, progress)))


@torch.no_grad()
def evaluate(peft_model, val_items: list[dict[str, list[int]]]) -> float:
    peft_model.eval()
    losses: list[float] = []
    for item in val_items:
        ids = torch.tensor([item["input_ids"]], dtype=torch.long, device="cuda")
        lbls = torch.tensor([item["labels"]], dtype=torch.long, device="cuda")
        loss = response_only_loss(peft_model, ids, lbls)
        losses.append(float(loss.item()))
    peft_model.train()
    return sum(losses) / max(1, len(losses))


def main() -> int:
    parser = argparse.ArgumentParser(description="Memory-safe RTX 4060 QLoRA trainer")
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--lr", type=float, default=1e-4, help="Pass 2 default 1e-4 (5e-5..1e-4 continuation, 2e-4 scratch)")
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--lora-dropout", type=float, default=0.05)
    parser.add_argument("--patience", type=int, default=1, help="Early-stop after N epochs without eval_loss improvement")
    parser.add_argument("--max-steps", type=int, default=-1, help="Set e.g. 10 for quick timing/VRAM probe")
    parser.add_argument("--skip-save", action="store_true")
    args = parser.parse_args()

    if not torch.cuda.is_available():
        print("ERROR: CUDA GPU not available!", file=sys.stderr)
        return 1

    random.seed(42)
    torch.manual_seed(42)
    torch.cuda.manual_seed_all(42)
    torch.cuda.reset_peak_memory_stats()

    print(f"GPU: {torch.cuda.get_device_name(0)}", flush=True)
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=False, local_files_only=True)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token

    train_items = tokenize_masked(load_jsonl(TRAIN_PATH), tokenizer, MAX_SEQ_LENGTH)
    val_items = tokenize_masked(load_jsonl(VAL_PATH), tokenizer, MAX_SEQ_LENGTH)

    # Pre-train mask audit
    s0 = train_items[0]
    unmasked = [t for t in s0["labels"] if t != -100]
    masked_n = len(s0["labels"]) - len(unmasked)
    print(f"=== PRE-TRAIN MASK AUDIT === total={len(s0['input_ids'])} masked={masked_n} unmasked={len(unmasked)}", flush=True)
    print("Unmasked start:", repr(tokenizer.decode(unmasked[:24])), flush=True)
    print("Unmasked end  :", repr(tokenizer.decode(unmasked[-12:])), flush=True)

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_use_double_quant=True,
        bnb_4bit_compute_dtype=torch.bfloat16,
    )
    model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        quantization_config=bnb_config,
        device_map={"": 0},
        dtype=torch.bfloat16,
        attn_implementation="sdpa",
        use_kernels=False,
        trust_remote_code=False,
        local_files_only=True,
    )
    model.config.use_cache = False
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.enable_input_require_grads()

    lora_config = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=args.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    trainable = [p for p in model.parameters() if p.requires_grad]
    optimizer = bnb.optim.PagedAdamW8bit(trainable, lr=args.lr, weight_decay=0.01)

    steps_per_epoch = math.ceil(len(train_items) / args.grad_accum)
    total_steps = args.max_steps if args.max_steps > 0 else steps_per_epoch * args.epochs
    warmup_steps = max(2, math.ceil(0.05 * total_steps))

    print(
        f"Starting QLoRA: epochs={args.epochs}, steps={total_steps}, grad_accum={args.grad_accum}, "
        f"warmup={warmup_steps}, lr={args.lr}, r={args.lora_r}, alpha={args.lora_alpha}, "
        f"dropout={args.lora_dropout}, patience={args.patience}",
        flush=True,
    )

    ADAPTER_DIR.mkdir(parents=True, exist_ok=True)
    global_step = 0
    best_eval_loss = float("inf")
    best_epoch = 0
    no_improve_epochs = 0
    epoch_evals: list[dict[str, Any]] = []
    train_logs: list[dict[str, Any]] = []
    t_start = time.perf_counter()

    model.train()
    for epoch in range(1, args.epochs + 1):
        random.shuffle(train_items)
        optimizer.zero_grad(set_to_none=True)
        accum_loss = 0.0
        accum_count = 0
        t_step = time.perf_counter()

        for idx, item in enumerate(train_items):
            ids = torch.tensor([item["input_ids"]], dtype=torch.long, device="cuda")
            lbls = torch.tensor([item["labels"]], dtype=torch.long, device="cuda")
            loss = response_only_loss(model, ids, lbls)
            loss_val = float(loss.item())

            if math.isnan(loss_val) or loss_val <= 0.0:
                raise RuntimeError(f"ABORT: Invalid loss {loss_val} at epoch {epoch} sample {idx}")

            (loss / args.grad_accum).backward()
            accum_loss += loss_val
            accum_count += 1

            is_step = (accum_count == args.grad_accum) or (idx == len(train_items) - 1)
            if is_step:
                lr_now = compute_lr(global_step, total_steps, warmup_steps, args.lr)
                for pg in optimizer.param_groups:
                    pg["lr"] = lr_now
                torch.nn.utils.clip_grad_norm_(trainable, 1.0)
                optimizer.step()
                optimizer.zero_grad(set_to_none=True)
                torch.cuda.empty_cache()
                global_step += 1

                avg_step_loss = accum_loss / accum_count
                step_sec = time.perf_counter() - t_step
                vram_mb = torch.cuda.memory_allocated() / (1024 * 1024)
                peak_mb = torch.cuda.max_memory_allocated() / (1024 * 1024)

                if global_step == 1 or global_step % 5 == 0 or global_step == total_steps:
                    print(
                        f"  step {global_step:3d}/{total_steps} | ep {epoch} | "
                        f"loss={avg_step_loss:.4f} | lr={lr_now:.2e} | "
                        f"{step_sec:.1f}s/step | alloc={vram_mb:.0f}MiB peak={peak_mb:.0f}MiB",
                        flush=True,
                    )
                    train_logs.append(
                        {"step": global_step, "epoch": epoch, "loss": round(avg_step_loss, 4), "sec": round(step_sec, 2)}
                    )

                accum_loss = 0.0
                accum_count = 0
                t_step = time.perf_counter()

                if args.max_steps > 0 and global_step >= args.max_steps:
                    elapsed = time.perf_counter() - t_start
                    print(
                        f"PROBE DONE in {elapsed:.1f}s ({elapsed / global_step:.2f}s/step) | "
                        f"peak_alloc={peak_mb:.1f} MiB",
                        flush=True,
                    )
                    return 0

        # End-of-epoch validation
        ev_loss = evaluate(model, val_items)
        epoch_evals.append({"epoch": epoch, "eval_loss": round(ev_loss, 4)})
        print(f"[eval] Epoch {epoch} complete -> eval_loss={ev_loss:.4f}", flush=True)

        if ev_loss < best_eval_loss and not args.skip_save:
            best_eval_loss = ev_loss
            best_epoch = epoch
            no_improve_epochs = 0
            model.save_pretrained(str(ADAPTER_DIR), safe_serialization=True)
            tokenizer.save_pretrained(str(ADAPTER_DIR))
            print(f"  -> Saved NEW BEST adapter (epoch {epoch}, eval_loss={ev_loss:.4f})", flush=True)
        elif ev_loss >= best_eval_loss:
            no_improve_epochs += 1
            if args.patience > 0 and no_improve_epochs >= args.patience:
                print(f"  -> Early stopping after {no_improve_epochs} epoch(s) without eval_loss improvement.", flush=True)
                break

    elapsed_sec = round(time.perf_counter() - t_start, 2)
    peak_vram_mb = round(torch.cuda.max_memory_allocated() / (1024 * 1024), 1)
    summary = {
        "base_model": BASE_MODEL,
        "train_rows": len(train_items),
        "val_rows": len(val_items),
        "epochs": args.epochs,
        "lora_r": 8,
        "lora_alpha": 16,
        "target_modules": ["q_proj", "k_proj", "v_proj", "o_proj"],
        "elapsed_sec": elapsed_sec,
        "peak_vram_mb": peak_vram_mb,
        "best_epoch": best_epoch,
        "best_eval_loss": round(best_eval_loss, 4),
        "epoch_eval_losses": epoch_evals,
        "train_logs": train_logs,
    }
    (ADAPTER_DIR / "train_summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(f"DONE in {elapsed_sec:.1f}s | peak_vram={peak_vram_mb:.1f} MiB | best_epoch={best_epoch} ({best_eval_loss:.4f})", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
