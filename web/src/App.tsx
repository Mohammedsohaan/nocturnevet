import { useState } from "react";
import { BenchmarkExplorer } from "./components/BenchmarkExplorer";
import { TriageView } from "./components/TriageView";
import type { RuntimeMode } from "./lib/triageClient";

type Tab = "triage" | "benchmark";

const MODE_PILL: Record<RuntimeMode, string> = {
  cloud_demo: "Cloud Demo",
  local_ollama: "Local Ollama",
  offline_only: "Offline Only",
};

export default function App() {
  const [tab, setTab] = useState<Tab>("triage");
  const [mode, setMode] = useState<RuntimeMode>("cloud_demo");

  return (
    <div className="min-h-screen bg-nv-bg text-nv-text flex flex-col">
      <header className="no-print sticky top-0 z-30 border-b border-white/10 bg-[#090B0E]/95">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-400">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 19V7l4.5 3.5h5L19 7v12H5Z" strokeLinejoin="round" />
                  <circle cx="12" cy="14.5" r="1.5" fill="currentColor" />
                </svg>
              </span>
              <span className="text-sm font-semibold tracking-tight text-[#F3F5F8]">
                NocturneVet
              </span>
              <span
                data-testid="header-mode-badge"
                className="hidden sm:inline-flex items-center rounded-md border border-white/10 bg-[#151922] px-2 py-0.5 font-mono text-[11px] text-[#9AA4B2]"
              >
                {MODE_PILL[mode]}
              </span>
            </div>

            <nav
              aria-label="Primary navigation"
              className="sm:hidden inline-flex rounded-md border border-white/10 bg-[#101319] p-0.5"
            >
              <button
                type="button"
                onClick={() => setTab("triage")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                  tab === "triage"
                    ? "bg-[#1F2532] text-[#F3F5F8]"
                    : "text-[#9AA4B2] hover:text-[#F3F5F8]"
                }`}
              >
                Triage
              </button>
              <button
                type="button"
                onClick={() => setTab("benchmark")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                  tab === "benchmark"
                    ? "bg-[#1F2532] text-[#F3F5F8]"
                    : "text-[#9AA4B2] hover:text-[#F3F5F8]"
                }`}
              >
                Benchmark
              </button>
            </nav>
          </div>

          <nav
            aria-label="Primary navigation desktop"
            className="hidden sm:inline-flex rounded-lg border border-white/10 bg-[#101319] p-0.5"
          >
            <button
              type="button"
              onClick={() => setTab("triage")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                tab === "triage"
                  ? "bg-[#1F2532] text-[#F3F5F8] shadow-sm"
                  : "text-[#9AA4B2] hover:text-[#F3F5F8]"
              }`}
            >
              Triage
            </button>
            <button
              type="button"
              onClick={() => setTab("benchmark")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                tab === "benchmark"
                  ? "bg-[#1F2532] text-[#F3F5F8] shadow-sm"
                  : "text-[#9AA4B2] hover:text-[#F3F5F8]"
              }`}
            >
              Benchmark Explorer
            </button>
          </nav>
        </div>

        <div className="border-t border-white/[0.06] bg-[#0C0F14]">
          <div className="max-w-5xl mx-auto px-4 py-1.5 flex items-center justify-center sm:justify-start">
            <p
              data-testid="permanent-disclaimer"
              className="text-[11px] sm:text-xs text-amber-300/90 text-center sm:text-left"
            >
              Feline Triage Prep &amp; First-Aid Companion — Not a Veterinarian. Cannot diagnose or prescribe.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-4 sm:py-6">
        {tab === "triage" ? (
          <TriageView mode={mode} onModeChange={setMode} />
        ) : (
          <BenchmarkExplorer />
        )}
      </main>
    </div>
  );
}
