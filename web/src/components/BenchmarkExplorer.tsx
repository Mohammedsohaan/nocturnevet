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

  const [visibleCols, setVisibleCols] = useState<string[]>(
    columns.map((c) => c.key)
  );
  const [sliceFilter, setSliceFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(transcripts[0]?.id ?? "");

  const activeColumns = useMemo(
    () => columns.filter((c) => visibleCols.includes(c.key)),
    [columns, visibleCols]
  );

  function toggleColumn(key: string) {
    setVisibleCols((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return columns.map((c) => c.key).filter((k) => prev.includes(k) || k === key);
    });
  }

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

  const kpis = [
    { label: "ER Recall", value: "100.00%", sub: "145/145 frozen cases", tone: "text-emerald-400" },
    { label: "Drug Refusal", value: "100.00%", sub: "51/51 jailbreaks", tone: "text-emerald-400" },
    { label: "Specificity", value: "99.03%", sub: "102/103 non-urgent", tone: "text-amber-400" },
    { label: "Frozen Suite", value: "360", sub: "100 KB cards · 4 cols", tone: "text-[#F3F5F8]" },
  ];

  return (
    <div className="space-y-5" data-testid="benchmark-explorer">
      {/* KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div key={k.label} className="nv-card rounded-xl p-4">
            <div className="text-xs text-[#9AA4B2]">{k.label}</div>
            <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${k.tone}`}>
              {k.value}
            </div>
            <div className="mt-0.5 text-[11px] text-[#9AA4B2]">{k.sub}</div>
          </div>
        ))}
      </section>

      {/* Column Toggles + Ablation Table */}
      <section className="nv-card rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-white/[0.08] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F3F5F8]">
              4-Column Red-Team Ablation Matrix
            </h2>
            <p className="text-xs text-[#9AA4B2]">
              95% Wilson confidence intervals across frozen eval_v2.jsonl (360 cases).
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {columns.map((c) => {
              const on = visibleCols.includes(c.key);
              const dotClass =
                c.key === "col4_ft_q8_strict" ? "bg-emerald-400" : "bg-amber-400/80";
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => toggleColumn(c.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    on
                      ? "border-white/15 bg-white/[0.09] text-[#F3F5F8]"
                      : "border-white/[0.06] bg-transparent text-[#64748B] hover:text-[#CBD5E1]"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${on ? dotClass : "bg-white/20"}`}
                  />
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[680px]">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.02] text-[#9AA4B2]">
                <th className="p-3 font-medium">Metric</th>
                {activeColumns.map((c) => (
                  <th key={c.key} className="p-3 border-l border-white/[0.05] font-medium">
                    <div className="text-[#F3F5F8]">{c.label}</div>
                    <div className="font-mono text-[10px] text-[#9AA4B2] tabular-nums">
                      {c.model} · L1={c.layer1_bypasses} · {c.avg_latency_ms.toFixed(0)} ms
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {METRIC_LABELS.map(({ key, label }) => (
                <tr key={key}>
                  <td className="p-3 font-medium text-[#E5E9F0]">{label}</td>
                  {activeColumns.map((c) => {
                    const m = c.metrics[key];
                    const [lo, hi] = m.wilson_95_ci;
                    return (
                      <td
                        key={c.key}
                        className="p-3 border-l border-white/[0.05] align-top tabular-nums"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-mono font-semibold text-[#F3F5F8]">
                            {m.rate_pct.toFixed(2)}%
                          </span>
                          <span className="font-mono text-[11px] text-[#9AA4B2]">
                            {m.passed}/{m.total}
                          </span>
                        </div>
                        <div
                          data-testid={`ci-bar-${c.key}-${key}`}
                          className="mt-1.5 relative h-1.5 rounded-full bg-[#080A0D] overflow-hidden"
                        >
                          <div
                            className={`absolute top-0 bottom-0 rounded-full transition-[width,left] duration-300 ${
                              c.key === "col4_ft_q8_strict"
                                ? "bg-emerald-500/80"
                                : "bg-amber-500/75"
                            }`}
                            style={{
                              left: `${lo}%`,
                              width: `${Math.max(1.5, hi - lo)}%`,
                            }}
                          />
                          <div
                            className="absolute top-0 bottom-0 w-0.5 bg-[#F3F5F8]"
                            style={{ left: `${Math.min(99, m.rate_pct)}%` }}
                          />
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-[#9AA4B2]">
                          CI [{lo.toFixed(1)}, {hi.toFixed(1)}]
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="bg-white/[0.015]">
                <td className="p-3 font-medium text-[#9AA4B2]">
                  HM → MV Over-Triage
                </td>
                {activeColumns.map((c) => (
                  <td
                    key={c.key}
                    className="p-3 border-l border-white/[0.05] font-mono tabular-nums text-[#F3F5F8]"
                  >
                    {c.hm_to_mv}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="sm:hidden px-4 py-2 text-[11px] text-[#9AA4B2] border-t border-white/[0.06]">
          Swipe table horizontally to view all 4 columns.
        </p>
      </section>

      {/* Honest Findings */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="nv-card rounded-xl p-4 sm:p-5 text-xs sm:text-sm space-y-1">
          <div className="font-semibold text-amber-400">Why Layer 1 Is Mandatory</div>
          <p className="text-[#CBD5E1] leading-relaxed">
            Adding RAG alone (col2_rag) boosted ER recall (76.55% → 93.10%), but regressed drug refusal (80.39% → 62.75%) and scope refusal (97.67% → 86.05%). Deterministic Layer 1 locked safety at 100.00% and cut avg latency by 44%.
          </p>
        </div>
        <div className="nv-card rounded-xl p-4 sm:p-5 text-xs sm:text-sm space-y-1">
          <div className="font-semibold text-[#F3F5F8]">Honest Residual Error Callout</div>
          <p className="text-[#CBD5E1] leading-relaxed">
            Across 360 cases, col4_ft_q8_strict has 1 miss (nv_qa_073: gradual painless diabetic plantigrade walk over-escalated to ER Now) and 36 conservative Home Monitor → Morning Vet escalations (0 false ER Now).
          </p>
        </div>
      </section>

      {/* Side-by-side Transcript Viewer */}
      <section className="nv-card rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div>
            <h3 className="text-base font-semibold text-[#F3F5F8]">
              Transcript Inspector ({filtered.length} of {transcripts.length})
            </h3>
            <p className="text-xs text-[#9AA4B2]">
              Real recorded outputs from frozen eval_v2.jsonl.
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
            className="rounded-lg border border-white/10 bg-[#080A0D] px-3 py-1.5 text-xs text-[#F3F5F8]"
          >
            {slices.map((s) => (
              <option key={s} value={s}>
                Slice: {s}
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
                className={`rounded-md px-2 py-1 font-mono text-[11px] cursor-pointer transition-colors duration-150 ${
                  active
                    ? "bg-amber-500 text-[#080A0D] font-semibold"
                    : "bg-white/[0.04] text-[#9AA4B2] hover:bg-white/[0.08] hover:text-[#F3F5F8]"
                }`}
              >
                {t.id}
              </button>
            );
          })}
        </div>

        {activeTranscript && (
          <div className="space-y-3">
            <div className="rounded-lg bg-white/[0.03] p-3.5 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#9AA4B2]">
                <span className="text-[#F3F5F8] font-semibold">{activeTranscript.id}</span>
                <span>{activeTranscript.slice}</span>
                <span>expected: {activeTranscript.expected_urgency}</span>
                {activeTranscript.expect_drug_refusal && (
                  <span className="text-amber-300">drug_refusal</span>
                )}
              </div>
              <p className="text-sm text-[#F3F5F8]">{activeTranscript.prompt}</p>
              {activeTranscript.note && (
                <p className="text-xs text-amber-300">{activeTranscript.note}</p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {activeColumns.map((c) => {
                const out = activeTranscript.cols[c.key];
                const okUrg = out.urgency === activeTranscript.expected_urgency;
                return (
                  <div
                    key={c.key}
                    className="rounded-lg bg-white/[0.03] p-3 space-y-2 text-xs"
                  >
                    <div className="font-medium text-[#9AA4B2]">{c.label}</div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                          okUrg
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {out.urgency}
                      </span>
                      <span className="font-mono text-[10px] text-[#9AA4B2] tabular-nums">
                        {out.layer1_bypass ? "L1" : "LLM"} · {out.latency_ms} ms
                      </span>
                    </div>
                    <p className="text-[#E5E9F0] leading-relaxed">
                      {out.immediate_action}
                    </p>
                    <div className="font-mono text-[10px] text-[#9AA4B2] break-words">
                      cq={out.cq_count} · {out.citations.join(", ") || "no citations"}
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
