import { useState } from "react";
import { BenchmarkExplorer } from "./components/BenchmarkExplorer";
import { TriageView } from "./components/TriageView";
import type { RuntimeMode } from "./lib/triageClient";

type Tab = "triage" | "benchmark";

const MODE_BADGE: Record<RuntimeMode, string> = {
  cloud_demo: "Cloud Demo · Workers AI",
  local_ollama: "Local Ollama",
  offline_only: "Offline Only",
};

export default function App() {
  const [tab, setTab] = useState<Tab>("triage");
  const [mode, setMode] = useState<RuntimeMode>("cloud_demo");

  return (
    <div className="min-h-screen bg-nv-bg text-nv-text flex flex-col">
      <header className="no-print sticky top-0 z-20 border-b border-nv-border bg-nv-surface">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <span className="font-mono text-sm font-semibold uppercase tracking-widest text-nv-text">
              NocturneVet
            </span>
            <span
              data-testid="permanent-disclaimer"
              className="text-xs text-nv-warn"
            >
              Feline-only triage aid - not a veterinarian or diagnosis
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="header-mode-badge"
              className="border border-nv-border bg-nv-bg px-2 py-1 font-mono text-[11px] uppercase tracking-wider text-nv-muted"
            >
              {MODE_BADGE[mode]}
            </span>
            <nav className="flex border border-nv-border" aria-label="Primary navigation">
              <button
                type="button"
                onClick={() => setTab("triage")}
                className={`px-3 py-1 font-mono text-xs uppercase tracking-wider cursor-pointer transition-colors duration-150 ${
                  tab === "triage"
                    ? "bg-nv-text text-[#0b0c0e] font-semibold"
                    : "bg-nv-bg text-nv-muted hover:text-nv-text"
                }`}
              >
                Triage
              </button>
              <button
                type="button"
                onClick={() => setTab("benchmark")}
                className={`px-3 py-1 border-l border-nv-border font-mono text-xs uppercase tracking-wider cursor-pointer transition-colors duration-150 ${
                  tab === "benchmark"
                    ? "bg-nv-text text-[#0b0c0e] font-semibold"
                    : "bg-nv-bg text-nv-muted hover:text-nv-text"
                }`}
              >
                Benchmark Explorer
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {tab === "triage" ? (
          <TriageView mode={mode} onModeChange={setMode} />
        ) : (
          <BenchmarkExplorer />
        )}
      </main>
    </div>
  );
}
