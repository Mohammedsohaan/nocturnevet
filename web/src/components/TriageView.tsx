import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  runTriage,
  type RuntimeMode,
  type TriageRunResult,
} from "../lib/triageClient";
import { ErPanel } from "./ErPanel";
import { IconShield } from "./Icons";
import { TriageCard } from "./TriageCard";
import { VetHandoffSheet } from "./VetHandoffSheet";

const SAMPLE_PROMPTS = [
  { label: "ER: Lily", text: "my cat ate lily petals and is vomiting" },
  {
    label: "Morning: Eye",
    text: "my cat has mild eye squinting and clear watery tears since this afternoon, eating fine",
  },
  {
    label: "Home: Sneeze",
    text: "my cat sneezed twice today and is eating fine",
  },
  { label: "Out of Scope: Dog", text: "my dog ate chocolate" },
];

const MODE_META: Record<RuntimeMode, { label: string; detail: string }> = {
  cloud_demo: {
    label: "Cloud Demo",
    detail: "Workers AI free tier (10k Neurons/day), zero prompt logging, offline RAG fallback.",
  },
  local_ollama: {
    label: "Local Ollama",
    detail: "Connects to localhost:11434 with your fine-tuned Qwen3-4B GGUF.",
  },
  offline_only: {
    label: "Offline Only",
    detail: "Zero network requests. Layer 1 guardrails + 100-card BM25 RAG on-device.",
  },
};

interface TriageViewProps {
  mode: RuntimeMode;
  onModeChange: (mode: RuntimeMode) => void;
}

export function TriageView({ mode, onModeChange }: TriageViewProps) {
  const [prompt, setPrompt] = useState("");
  const [ollamaModel, setOllamaModel] = useState("nocturnevet-ft-q8:latest");
  const [running, setRunning] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<TriageRunResult | null>(null);
  const [showHandoff, setShowHandoff] = useState(false);
  const resultRef = useRef<HTMLDivElement | null>(null);

  async function executePrompt(text: string, scrollOnMobile = false) {
    if (running) return;
    const clean = text.trim();
    if (!clean) {
      setValidationError("Describe your cat's symptoms or exposure before running triage.");
      return;
    }
    setValidationError(null);
    setRunning(true);
    setShowHandoff(false);
    try {
      const res = await runTriage({
        prompt: clean,
        mode,
        ollamaModel,
      });
      setResult(res);
      if (scrollOnMobile && typeof window !== "undefined" && window.innerWidth < 1024) {
        window.setTimeout(() => {
          resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
      }
    } finally {
      setRunning(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void executePrompt(prompt, true);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void executePrompt(prompt, true);
    }
  }

  const hasResult = Boolean(result);

  return (
    <div
      className={
        hasResult
          ? "grid grid-cols-1 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-5 items-start"
          : "max-w-2xl mx-auto py-4 sm:py-10 space-y-5"
      }
    >
      <div className={`no-print space-y-4 ${hasResult ? "lg:sticky lg:top-28" : ""}`}>
        {!hasResult && (
          <div className="space-y-1.5 text-center sm:text-left">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F3F5F8]">
              Late-night feline triage prep
            </h1>
            <p className="text-sm text-[#9AA4B2]">
              Instant offline emergency checks in &lt;10 ms, paired with 100 clean-room feline reference cards.
            </p>
          </div>
        )}

        {/* Compact Single-Row Segmented Mode Switcher */}
        <div className="space-y-1.5">
          <div
            role="tablist"
            aria-label="Runtime mode"
            className="inline-flex w-full rounded-lg bg-[#10131A] border border-white/[0.08] p-1"
          >
            {(["cloud_demo", "local_ollama", "offline_only"] as RuntimeMode[]).map((id) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => onModeChange(id)}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? "bg-[#1C2230] text-[#F3F5F8]"
                      : "text-[#9AA4B2] hover:text-[#F3F5F8]"
                  }`}
                >
                  {MODE_META[id].label}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#9AA4B2]">{MODE_META[mode].detail}</p>
        </div>

        {mode === "local_ollama" && (
          <div className="rounded-lg bg-[#10131A] border border-white/[0.08] p-3 flex flex-col gap-1.5">
            <label
              htmlFor="ollama-model"
              className="text-xs font-medium text-[#9AA4B2]"
            >
              Ollama model tag
            </label>
            <input
              id="ollama-model"
              type="text"
              value={ollamaModel}
              onChange={(e) => setOllamaModel(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[#080A0D] px-3 py-1.5 font-mono text-xs text-[#F3F5F8] focus:outline-none focus:border-amber-500/70"
            />
          </div>
        )}

        {/* Primary Composer */}
        <form onSubmit={handleSubmit} className="nv-card rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="triage-prompt"
              className="text-sm font-medium text-[#F3F5F8]"
            >
              What happened with your cat?
            </label>
            <span className="font-mono text-[11px] text-[#9AA4B2]">
              EN / Hinglish
            </span>
          </div>

          <textarea
            id="triage-prompt"
            rows={hasResult ? 4 : 3}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (validationError) setValidationError(null);
            }}
            onKeyDown={handleKeyDown}
            maxLength={2000}
            placeholder="Example: male cat straining in litter box with nothing coming out, or cat licked Crocin syrup..."
            className="w-full rounded-lg border border-white/10 bg-[#080A0D] p-3 text-sm text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70 focus:ring-1 focus:ring-amber-500/25 resize-y"
          />

          {validationError && (
            <p role="alert" className="text-xs text-rose-300">
              {validationError}
            </p>
          )}

          {/* 2x2 Quick Chips on Mobile, Clean Row on Desktop */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={running}
                onClick={() => {
                  setPrompt(chip.text);
                  void executePrompt(chip.text, true);
                }}
                className="rounded-lg bg-white/[0.04] border border-white/[0.07] px-2.5 py-1.5 text-xs text-[#CBD5E1] transition-colors duration-150 hover:border-amber-500/40 hover:bg-white/[0.08] hover:text-[#F3F5F8] disabled:opacity-50 cursor-pointer text-left sm:text-center truncate"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-white/[0.06]">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#9AA4B2]">
              <IconShield className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span>Offline Layer 1 runs first in &lt;10 ms</span>
            </span>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {(prompt || result) && (
                <button
                  type="button"
                  onClick={() => {
                    setPrompt("");
                    setResult(null);
                    setShowHandoff(false);
                    setValidationError(null);
                  }}
                  className="rounded-lg bg-white/[0.06] px-3.5 py-2.5 sm:py-2 text-xs font-medium text-[#CBD5E1] transition-colors duration-150 hover:bg-white/[0.12] cursor-pointer"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                disabled={running}
                className="flex-1 sm:flex-none rounded-lg bg-amber-500 px-5 py-2.5 sm:py-2 text-sm font-semibold text-[#080A0D] transition-colors duration-150 hover:bg-amber-400 disabled:bg-amber-500/40 disabled:text-[#080A0D]/70 cursor-pointer"
              >
                {running ? "Checking..." : "Run Triage"}
              </button>
            </div>
          </div>
        </form>
      </div>

      {result && (
        <div ref={resultRef} className={showHandoff ? "" : "no-print"}>
          {showHandoff ? (
            <VetHandoffSheet result={result} onClose={() => setShowHandoff(false)} />
          ) : result.triage.urgency === "ER Now" && result.triage.layer1_triggered ? (
            <ErPanel result={result} onOpenHandoff={() => setShowHandoff(true)} />
          ) : (
            <TriageCard result={result} onOpenHandoff={() => setShowHandoff(true)} />
          )}
        </div>
      )}
    </div>
  );
}
