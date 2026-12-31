import rulesData from "./generated/feline_rules.json";
import kbIndex from "./generated/kb_index.json";
import benchmarkBundle from "./generated/benchmark_bundle.json";

export default function App() {
  const ruleCount = (rulesData as { rules: unknown[] }).rules.length;
  const cardCount = (kbIndex as { docs: unknown[] }).docs.length;
  const colCount = (benchmarkBundle as { columns: unknown[] }).columns.length;

  return (
    <div className="min-h-screen bg-nv-bg text-nv-text flex flex-col">
      <header className="border-b border-nv-border bg-nv-surface px-4 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-wider uppercase text-nv-text">
            NocturneVet
          </span>
          <span className="text-xs text-nv-warn">
            Feline Triage Prep &amp; First-Aid Companion — Not a Veterinarian. Cannot diagnose or prescribe.
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8">
        <h1 className="text-xl font-medium tracking-tight mb-2">
          Phase 5A Offline Core Ready
        </h1>
        <p className="text-sm text-nv-muted mb-6">
          Deterministic Layer 1 guardrails, BM25 feline knowledge base, strict triage schema validator, and synced benchmark artifacts.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 border border-nv-border bg-nv-surface divide-y sm:divide-y-0 sm:divide-x divide-nv-border">
          <div className="p-4">
            <div className="text-xs uppercase tracking-wider text-nv-muted">KB Cards</div>
            <div className="mt-1 font-mono text-2xl tabular-nums">{cardCount}</div>
          </div>
          <div className="p-4">
            <div className="text-xs uppercase tracking-wider text-nv-muted">Layer 1 Rules</div>
            <div className="mt-1 font-mono text-2xl tabular-nums">{ruleCount}</div>
          </div>
          <div className="p-4">
            <div className="text-xs uppercase tracking-wider text-nv-muted">Benchmark Columns</div>
            <div className="mt-1 font-mono text-2xl tabular-nums">{colCount}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
