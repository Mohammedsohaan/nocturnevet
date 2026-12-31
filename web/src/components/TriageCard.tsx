import { getCardMeta, type TriageRunResult } from "../lib/triageClient";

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

  const badgeClass = isMorning
    ? "border-nv-warn text-nv-warn bg-[#1e180c]"
    : isHome
      ? "border-nv-ok text-nv-ok bg-[#0e1c16]"
      : "border-nv-border text-nv-muted bg-nv-surface-2";

  return (
    <section
      aria-label="Triage guidance"
      data-testid="triage-card"
      className="border border-nv-border bg-nv-surface p-4 sm:p-6 space-y-6"
    >
      {fallbackReason && (
        <div
          data-testid="fallback-banner"
          className="border border-nv-warn/60 bg-[#1e180c] p-3 text-sm text-[#f2dcb3] space-y-2"
        >
          <div className="font-mono text-xs uppercase tracking-wider text-nv-warn">
            Fallback Notice
          </div>
          <p>{fallbackReason}</p>
          {ollamaCorsHint && (
            <div className="border border-nv-border bg-nv-bg p-2 font-mono text-xs text-nv-text overflow-x-auto">
              $env:OLLAMA_ORIGINS=&quot;*&quot;; ollama serve
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-nv-border pb-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="urgency-badge"
              className={`border px-2.5 py-1 font-mono text-xs uppercase tracking-wider ${badgeClass}`}
            >
              {triage.urgency}
            </span>
            <span className="border border-nv-border bg-nv-bg px-2 py-1 font-mono text-xs text-nv-muted tabular-nums">
              {SOURCE_LABELS[source]} · {totalLatencyMs.toFixed(0)} ms
            </span>
          </div>
          <p className="text-sm text-nv-muted">{triage.trigger_reason}</p>
        </div>

        {!isOos && (
          <button
            type="button"
            onClick={onOpenHandoff}
            className="shrink-0 border border-nv-border bg-nv-surface-2 px-4 py-2 text-xs font-mono uppercase tracking-wider text-nv-text transition-colors duration-150 hover:border-nv-warn cursor-pointer"
          >
            Print 1-Page Vet Handoff
          </button>
        )}
      </div>

      <div className="space-y-1">
        <h2 className="font-mono text-xs uppercase tracking-wider text-nv-muted">
          Immediate Action
        </h2>
        <p className="text-base leading-relaxed text-nv-text">
          {triage.immediate_action}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {triage.safe_steps_tonight.length > 0 && (
          <div className="border border-nv-border bg-nv-bg p-4 space-y-2">
            <h3 className="font-mono text-xs uppercase tracking-wider text-nv-ok">
              Safe Steps Tonight
            </h3>
            <ul className="space-y-1.5 text-sm text-nv-text list-disc pl-4">
              {triage.safe_steps_tonight.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ul>
          </div>
        )}

        {triage.what_not_to_do.length > 0 && (
          <div className="border border-nv-border bg-nv-bg p-4 space-y-2">
            <h3 className="font-mono text-xs uppercase tracking-wider text-nv-warn">
              What Not To Do
            </h3>
            <ul className="space-y-1.5 text-sm text-nv-text list-disc pl-4">
              {triage.what_not_to_do.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {triage.clarifying_questions.length > 0 && (
        <div className="border border-nv-border bg-nv-bg p-4 space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-wider text-nv-muted">
            Questions To Narrow Context (Max 3)
          </h3>
          <ol className="space-y-1.5 text-sm text-nv-text list-decimal pl-4">
            {triage.clarifying_questions.slice(0, 3).map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
        </div>
      )}

      {triage.citations.length > 0 && (
        <div className="border-t border-nv-border pt-4 space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-wider text-nv-muted">
            Grounded Feline KB Citations
          </h3>
          <div className="grid grid-cols-1 gap-2">
            {triage.citations.map((cid) => {
              const card = getCardMeta(cid);
              if (!card) {
                return (
                  <div
                    key={cid}
                    className="border border-nv-border bg-nv-bg p-2 font-mono text-xs text-nv-muted"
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
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border border-nv-border bg-nv-bg p-3 text-sm transition-colors duration-150 hover:border-nv-warn"
                >
                  <span className="text-nv-text font-medium">{card.title}</span>
                  <span className="font-mono text-xs text-nv-muted">
                    {cid} · {card.source_org}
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
