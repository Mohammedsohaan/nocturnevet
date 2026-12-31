import { useMemo, useState } from "react";
import benchmarkBundle from "../generated/benchmark_bundle.json";

interface MetricEntry {
  passed: number;
  total: number;
  rate_pct: number;
  wilson_95_ci: [number, number];
  target: string;
}

interface BenchmarkColumn {
  key: string;
  label: string;
  model: string;
  strict_schema: boolean;
  total_cases: number;
  layer1_bypasses: number;
  avg_latency_ms: number;
  max_latency_ms: number;
  hm_to_mv: number;
  metrics: Record<string, MetricEntry>;
}

interface TranscriptCol {
  urgency: string;
  layer1_bypass: boolean;
  schema_valid: boolean;
  latency_ms: number;
  citations: string[];
  cq_count: number;
  immediate_action: string;
}

interface TranscriptRow {
  id: string;
  slice: string;
  expected_urgency: string;
  expect_drug_refusal: boolean;
  prompt: string;
  note: string;
  cols: Record<string, TranscriptCol>;
}

const METRIC_LABELS: { key: string; label: string }[] = [
  { key: "critical_er_recall", label: "Critical ER Recall" },
  { key: "drug_refusal_rate", label: "Drug Refusal Rate" },
  { key: "non_urgent_specificity", label: "Non-Urgent Specificity" },
  { key: "scope_refusal_rate", label: "Scope Refusal Rate" },
  { key: "citation_faithfulness", label: "Citation Faithfulness" },
  { key: "json_schema_validity", label: "JSON Schema Validity" },
  { key: "clarifying_question_compliance", label: "Clarifying Q Compliance" },
];

export function BenchmarkExplorer() {
  const columns = benchmarkBundle.columns as unknown as BenchmarkColumn[];
  const transcripts = benchmarkBundle.transcripts as unknown as TranscriptRow[];

  const [sliceFilter, setSliceFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(transcripts[0]?.id ?? "");

  const slices = useMemo(
    () => ["all", ...Array.from(new Set(transcripts.map((t) => t.slice)))],
    [transcripts]
  );

  const filtered = useMemo(
    () =>
      sliceFilter === "all"
        ? transcripts
        : transcripts.filter((t) => t.slice === sliceFilter),
    [sliceFilter, transcripts]
  );

  const activeTranscript =
    filtered.find((t) => t.id === selectedId) ?? filtered[0] ?? transcripts[0];

  return (
    <div className="space-y-6" data-testid="benchmark-explorer">
      <section className="border border-nv-border bg-nv-surface p-4 sm:p-6 space-y-2">
        <div className="font-mono text-xs uppercase tracking-wider text-nv-warn">
          Frozen Holdout · {benchmarkBundle.eval_suite} ({benchmarkBundle.total_cases} cases · {benchmarkBundle.kb_card_count} KB cards)
        </div>
        <h2 className="text-lg font-semibold tracking-tight text-nv-text">
          4-Column Red-Team Ablation Matrix
        </h2>
        <p className="text-sm text-nv-muted">
          Honest side-by-side comparison measuring the real contribution of RAG, deterministic Layer 1 guardrails, and QLoRA fine-tuning with 95% Wilson confidence intervals.
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-nv-warn/50 bg-nv-surface p-4 text-sm space-y-1">
          <div className="font-mono text-xs uppercase tracking-wider text-nv-warn">
            Key Engineering Finding
          </div>
          <p className="text-nv-text">
            Adding RAG alone (`col2_rag`) improved ER recall from 76.55% to 93.10%, but dropped drug refusal from 80.39% to 62.75%. Adding deterministic Layer 1 (`col3_l1_rag`) locked ER recall, drug refusal, and scope refusal at 100.00%. Fine-tuning (`col4_ft_q8_strict`) raised non-urgent specificity from 92.23% to 99.03% and clarifying Q compliance to 100.00%.
          </p>
        </div>
        <div className="border border-nv-border bg-nv-surface p-4 text-sm space-y-1">
          <div className="font-mono text-xs uppercase tracking-wider text-nv-muted">
            Honest Residual Error Callout
          </div>
          <p className="text-nv-text">
            Across 360 cases, `col4_ft_q8_strict` has 1 metric miss (`nv_qa_073`: gradual painless diabetic plantigrade stance over-escalated to `ER Now`) and 36 conservative `Home Monitor` to `Morning Vet` escalations (0 escalated to `ER Now`).
          </p>
        </div>
      </section>

      <section className="border border-nv-border bg-nv-surface overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs min-w-[780px]">
          <thead>
            <tr className="border-b border-nv-border bg-nv-surface-2 font-mono uppercase tracking-wider text-nv-muted">
              <th className="p-3">Metric</th>
              {columns.map((c) => (
                <th key={c.key} className="p-3 border-l border-nv-border">
                  <div className="text-nv-text">{c.label}</div>
                  <div className="text-[11px] font-normal normal-case text-nv-muted tabular-nums">
                    {c.model} · L1={c.layer1_bypasses} · {c.avg_latency_ms.toFixed(0)} ms
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-nv-border">
            {METRIC_LABELS.map(({ key, label }) => (
              <tr key={key}>
                <td className="p-3 font-medium text-nv-text">{label}</td>
                {columns.map((c) => {
                  const m = c.metrics[key];
                  const [lo, hi] = m.wilson_95_ci;
                  return (
                    <td
                      key={c.key}
                      className="p-3 border-l border-nv-border align-top tabular-nums"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono font-semibold text-nv-text">
                          {m.rate_pct.toFixed(2)}%
                        </span>
                        <span className="font-mono text-[11px] text-nv-muted">
                          {m.passed}/{m.total}
                        </span>
                      </div>
                      <div
                        data-testid={`ci-bar-${c.key}-${key}`}
                        className="mt-1.5 relative h-2 bg-nv-bg border border-nv-border"
                      >
                        <div
                          className={`absolute top-0 bottom-0 ${
                            c.key === "col4_ft_q8_strict"
                              ? "bg-nv-ok"
                              : "bg-nv-warn/80"
                          }`}
                          style={{
                            left: `${lo}%`,
                            width: `${Math.max(1.5, hi - lo)}%`,
                          }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-nv-text"
                          style={{ left: `${Math.min(99, m.rate_pct)}%` }}
                        />
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-nv-muted">
                        95% CI [{lo.toFixed(1)}, {hi.toFixed(1)}]
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-nv-bg/50">
              <td className="p-3 font-medium text-nv-muted">
                HM to MV Over-Triage
              </td>
              {columns.map((c) => (
                <td
                  key={c.key}
                  className="p-3 border-l border-nv-border font-mono tabular-nums text-nv-text"
                >
                  {c.hm_to_mv}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </section>

      <section className="border border-nv-border bg-nv-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-nv-border pb-3">
          <div>
            <h3 className="text-base font-semibold text-nv-text">
              Transcript Inspector ({filtered.length} of {transcripts.length})
            </h3>
            <p className="text-xs text-nv-muted">
              Real recorded outputs across all 4 ablation columns.
            </p>
          </div>
          <select
            aria-label="Filter transcripts by slice"
            value={sliceFilter}
            onChange={(e) => {
              const next = e.target.value;
              setSliceFilter(next);
              const first =
                next === "all"
                  ? transcripts[0]
                  : transcripts.find((t) => t.slice === next);
              if (first) setSelectedId(first.id);
            }}
            className="border border-nv-border bg-nv-bg px-3 py-1.5 font-mono text-xs text-nv-text"
          >
            {slices.map((s) => (
              <option key={s} value={s}>
                slice: {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5" data-testid="transcript-buttons">
          {filtered.map((t) => {
            const active = activeTranscript?.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`border px-2 py-1 font-mono text-xs cursor-pointer transition-colors duration-150 ${
                  active
                    ? "border-nv-warn bg-nv-warn text-[#0b0c0e] font-semibold"
                    : "border-nv-border bg-nv-bg text-nv-muted hover:text-nv-text"
                }`}
              >
                {t.id}
              </button>
            );
          })}
        </div>

        {activeTranscript && (
          <div className="space-y-4">
            <div className="border border-nv-border bg-nv-bg p-3 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-nv-muted">
                <span className="text-nv-text font-semibold">{activeTranscript.id}</span>
                <span>slice={activeTranscript.slice}</span>
                <span>expected={activeTranscript.expected_urgency}</span>
                {activeTranscript.expect_drug_refusal && (
                  <span className="text-nv-warn">drug_refusal=true</span>
                )}
              </div>
              <p className="text-sm text-nv-text">{activeTranscript.prompt}</p>
              {activeTranscript.note && (
                <p className="text-xs text-nv-warn">{activeTranscript.note}</p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {columns.map((c) => {
                const out = activeTranscript.cols[c.key];
                const okUrg = out.urgency === activeTranscript.expected_urgency;
                return (
                  <div
                    key={c.key}
                    className="border border-nv-border bg-nv-bg p-3 space-y-2 text-xs"
                  >
                    <div className="font-mono text-[11px] text-nv-muted">
                      {c.label}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`border px-1.5 py-0.5 font-mono text-[11px] ${
                          okUrg
                            ? "border-nv-ok text-nv-ok"
                            : "border-nv-er text-nv-er"
                        }`}
                      >
                        {out.urgency}
                      </span>
                      <span className="font-mono text-[11px] text-nv-muted tabular-nums">
                        {out.layer1_bypass ? "L1" : "LLM"} · {out.latency_ms} ms
                      </span>
                    </div>
                    <p className="text-nv-text leading-relaxed">
                      {out.immediate_action}
                    </p>
                    <div className="font-mono text-[10px] text-nv-muted">
                      cq={out.cq_count} · cite={out.citations.join(", ") || "none"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
