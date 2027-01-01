import { getCardMeta, type TriageRunResult } from "../lib/triageClient";
import { IconExternal, IconPrinter } from "./Icons";

interface TriageCardProps {
  result: TriageRunResult;
  onOpenHandoff: () => void;
}

const SOURCE_LABELS: Record<TriageRunResult["source"], string> = {
  layer1_offline: "Layer 1 Offline",
  cloud_demo: "Cloud Demo · Workers AI",
  local_ollama: "Local Ollama",
  offline_rag_fallback: "Offline RAG Fallback",
  offline_rag: "Offline Only · BM25 RAG",
};

export function TriageCard({ result, onOpenHandoff }: TriageCardProps) {
  const { triage, source, totalLatencyMs, fallbackReason, ollamaCorsHint } = result;
  const isOos = triage.urgency === "Out of Scope";
  const isMorning = triage.urgency === "Morning Vet";
  const isHome = triage.urgency === "Home Monitor";

  const accentBorder = isMorning
    ? "border-l-amber-500"
    : isHome
      ? "border-l-emerald-500"
      : "border-l-slate-400";

  const badgeClass = isMorning
    ? "text-amber-300 bg-amber-500/15"
    : isHome
      ? "text-emerald-300 bg-emerald-500/15"
      : "text-[#CBD5E1] bg-white/[0.08]";

  return (
    <section
      aria-label="Triage guidance"
      data-testid="triage-card"
      className={`nv-card rounded-xl border-l-4 ${accentBorder} p-5 sm:p-6 space-y-5`}
    >
      {fallbackReason && (
        <div
          data-testid="fallback-banner"
          className="rounded-lg bg-amber-500/10 p-3.5 text-sm text-amber-100 space-y-2"
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            Fallback Status
          </div>
          <p className="text-xs sm:text-sm">{fallbackReason}</p>
          {ollamaCorsHint && (
            <div className="rounded-md bg-[#080A0D] p-2.5 font-mono text-xs text-[#F3F5F8] overflow-x-auto">
              $env:OLLAMA_ORIGINS=&quot;*&quot;; ollama serve
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-white/[0.08] pb-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="urgency-badge"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${badgeClass}`}
            >
              {triage.urgency}
            </span>
            <span className="rounded-md bg-white/[0.05] px-2 py-1 font-mono text-[11px] text-[#9AA4B2] tabular-nums">
              {SOURCE_LABELS[source]} · {totalLatencyMs.toFixed(0)} ms
            </span>
          </div>
          <p className="text-sm text-[#9AA4B2]">{triage.trigger_reason}</p>
        </div>

        {!isOos && (
          <button
            type="button"
            onClick={onOpenHandoff}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-lg bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-[#F3F5F8] transition-colors duration-150 hover:bg-white/[0.14] cursor-pointer"
          >
            <IconPrinter className="h-3.5 w-3.5" />
            <span>Print 1-Page Vet Handoff</span>
          </button>
        )}
      </div>

      <div className="space-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
          Immediate Action
        </h2>
        <p className="text-base leading-relaxed text-[#F3F5F8]">
          {triage.immediate_action}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {triage.safe_steps_tonight.length > 0 && (
          <div className="rounded-lg bg-emerald-500/[0.06] p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Safe Steps Tonight
            </h3>
            <ul className="space-y-1.5 text-sm text-[#E5E9F0] list-disc pl-4">
              {triage.safe_steps_tonight.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ul>
          </div>
        )}

        {triage.what_not_to_do.length > 0 && (
          <div className="rounded-lg bg-amber-500/[0.06] p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              What Not To Do
            </h3>
            <ul className="space-y-1.5 text-sm text-[#E5E9F0] list-disc pl-4">
              {triage.what_not_to_do.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {triage.clarifying_questions.length > 0 && (
        <div className="pt-3 border-t border-white/[0.06] space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
            What to Watch For / Clarifying Questions
          </h3>
          <ol className="space-y-1.5 text-sm text-[#E5E9F0] list-decimal pl-4">
            {triage.clarifying_questions.slice(0, 3).map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
        </div>
      )}

      {triage.citations.length > 0 && (
        <div className="border-t border-white/[0.06] pt-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
            Grounded Feline KB Sources
          </h3>
          <div className="space-y-1.5">
            {triage.citations.map((cid) => {
              const card = getCardMeta(cid);
              if (!card) {
                return (
                  <div
                    key={cid}
                    className="rounded-md bg-white/[0.04] px-3 py-2 font-mono text-xs text-[#9AA4B2]"
                  >
                    {cid}
                  </div>
                );
              }
              return (
                <a
                  key={cid}
                  href={card.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg bg-white/[0.03] px-3.5 py-2.5 text-sm transition-colors duration-150 hover:bg-white/[0.07]"
                >
                  <span className="text-[#F3F5F8] font-medium">{card.title}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9AA4B2]">
                    {cid} · {card.source_org}
                    <IconExternal className="h-3 w-3" />
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
