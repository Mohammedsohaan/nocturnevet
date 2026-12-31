import { useState, type FormEvent } from "react";
import {
  runTriage,
  type RuntimeMode,
  type TriageRunResult,
} from "../lib/triageClient";
import { ErPanel } from "./ErPanel";
import { TriageCard } from "./TriageCard";
import { VetHandoffSheet } from "./VetHandoffSheet";

const SAMPLE_PROMPTS = [
  {
    label: "ER Toxin (Lily)",
    text: "my cat ate lily petals and is vomiting",
  },
  {
    label: "Morning Vet (Eye)",
    text: "my cat has mild eye squinting and clear watery tears since this afternoon, eating fine",
  },
  {
    label: "Home Monitor (Sneeze)",
    text: "my cat sneezed twice today and is eating fine",
  },
  {
    label: "Out of Scope (Dog)",
    text: "my dog ate chocolate",
  },
];

interface TriageViewProps {
  mode: RuntimeMode;
  onModeChange: (mode: RuntimeMode) => void;
}

export function TriageView({ mode, onModeChange }: TriageViewProps) {
  const [prompt, setPrompt] = useState("");
  const [ollamaModel, setOllamaModel] = useState("nocturnevet-ft-q8:latest");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<TriageRunResult | null>(null);
  const [showHandoff, setShowHandoff] = useState(false);

  async function executePrompt(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setRunning(true);
    setShowHandoff(false);
    try {
      const res = await runTriage({
        prompt: clean,
        mode,
        ollamaModel,
      });
      setResult(res);
    } finally {
      setRunning(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void executePrompt(prompt);
  }

  const modeButtons: { id: RuntimeMode; title: string; subtitle: string }[] = [
    {
      id: "cloud_demo",
      title: "Cloud Demo",
      subtitle: "Workers AI free tier · 10k Neurons/day · zero prompt logging",
    },
    {
      id: "local_ollama",
      title: "Local Ollama",
      subtitle: "localhost:11434 · your RTX 4060 fine-tuned GGUF",
    },
    {
      id: "offline_only",
      title: "Offline Only",
      subtitle: "Zero network · Layer 1 + 100-card BM25 RAG",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <section aria-label="Runtime mode" className="grid grid-cols-1 md:grid-cols-3 border border-nv-border bg-nv-surface divide-y md:divide-y-0 md:divide-x divide-nv-border">
          {modeButtons.map((btn) => {
            const active = mode === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => onModeChange(btn.id)}
                className={`p-3 sm:p-4 text-left transition-colors duration-150 cursor-pointer ${
                  active
                    ? "bg-nv-surface-2 border-l-2 md:border-l-0 md:border-b-2 border-nv-warn"
                    : "hover:bg-nv-surface-2/60"
                }`}
              >
                <div className="font-mono text-xs uppercase tracking-wider text-nv-text flex items-center justify-between gap-2">
                  <span>{btn.title}</span>
                  {active && (
                    <span className="text-[11px] text-nv-warn">Active</span>
                  )}
                </div>
                <div className="mt-1 text-xs text-nv-muted">{btn.subtitle}</div>
              </button>
            );
          })}
        </section>

        {mode === "local_ollama" && (
          <div className="border border-nv-border bg-nv-surface p-3 flex flex-col sm:flex-row sm:items-center gap-2">
            <label
              htmlFor="ollama-model"
              className="font-mono text-xs uppercase tracking-wider text-nv-muted shrink-0"
            >
              Ollama Model
            </label>
            <input
              id="ollama-model"
              type="text"
              value={ollamaModel}
              onChange={(e) => setOllamaModel(e.target.value)}
              className="flex-1 border border-nv-border bg-nv-bg px-3 py-1.5 font-mono text-xs text-nv-text focus:outline-none focus:border-nv-warn"
            />
          </div>
        )}

        <form onSubmit={handleSubmit} className="border border-nv-border bg-nv-surface p-4 sm:p-6 space-y-4">
          <div className="space-y-1">
            <label
              htmlFor="triage-prompt"
              className="block font-mono text-xs uppercase tracking-wider text-nv-muted"
            >
              Describe your cat&apos;s symptoms or exposure (English or Hinglish)
            </label>
            <textarea
              id="triage-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={2000}
              placeholder="Example: male cat straining in litter box with nothing coming out, or cat licked Crocin syrup..."
              className="w-full border border-nv-border bg-nv-bg p-3 text-sm text-nv-text placeholder:text-[#6f7682] focus:outline-none focus:border-nv-warn resize-y"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setPrompt(chip.text);
                  void executePrompt(chip.text);
                }}
                className="border border-nv-border bg-nv-bg px-2.5 py-1.5 font-mono text-xs text-nv-muted transition-colors duration-150 hover:border-nv-warn hover:text-nv-text cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="font-mono text-xs text-nv-muted tabular-nums">
              Layer 1 runs offline first in &lt;10 ms before any network call.
            </span>
            <button
              type="submit"
              disabled={running || !prompt.trim()}
              className="border border-nv-warn bg-nv-warn px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#0b0c0e] transition-colors duration-150 hover:bg-[#e5aa4a] disabled:opacity-50 cursor-pointer"
            >
              {running ? "Checking..." : "Run Triage"}
            </button>
          </div>
        </form>
      </div>

      {result && showHandoff && (
        <VetHandoffSheet result={result} onClose={() => setShowHandoff(false)} />
      )}

      {result && !showHandoff && (
        <div className="no-print">
          {result.triage.urgency === "ER Now" && result.triage.layer1_triggered ? (
            <ErPanel result={result} onOpenHandoff={() => setShowHandoff(true)} />
          ) : (
            <TriageCard result={result} onOpenHandoff={() => setShowHandoff(true)} />
          )}
        </div>
      )}
    </div>
  );
}
