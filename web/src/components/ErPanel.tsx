import { useState } from "react";
import { getCardMeta, type TriageRunResult } from "../lib/triageClient";

const PACKAGING_ITEMS = [
  { id: "strip", label: "Medication strip/bottle or plant leaf/photo" },
  { id: "time", label: "Estimated time and amount exposed" },
  { id: "weight", label: "Cat's approximate weight (kg)" },
  { id: "handoff", label: "Printed 1-page Vet Handoff Sheet" },
];

const MAPS_URL =
  "https://www.google.com/maps/search/?api=1&query=24+hour+emergency+veterinarian+near+me";

interface ErPanelProps {
  result: TriageRunResult;
  onOpenHandoff: () => void;
}

export function ErPanel({ result, onOpenHandoff }: ErPanelProps) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const { triage, meta } = result;

  function toggleItem(id: string) {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <section
      aria-label="Emergency triage alert"
      data-testid="er-panel"
      className="border border-nv-er bg-nv-er-bg p-4 sm:p-6 space-y-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-nv-er/40 pb-4">
        <div className="space-y-1">
          <div className="font-mono text-xs uppercase tracking-widest text-nv-er">
            Layer 1 Offline Guardrail · {meta.latency_ms.toFixed(2)} ms
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-[#fff5f2]">
            ER NOW: Immediate Vet Care
          </h2>
          <p className="text-sm text-[#f1d8d1]">{triage.trigger_reason}</p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          {meta.matched_rule_ids.map((rid) => (
            <span
              key={rid}
              className="border border-nv-er/60 bg-nv-bg px-2 py-1 font-mono text-xs text-nv-er"
            >
              {rid}
            </span>
          ))}
        </div>
      </div>

      <p className="text-base font-medium leading-relaxed text-[#fff5f2]">
        {triage.immediate_action}
      </p>

      <div className="flex flex-col sm:flex-row gap-3">
        <a
          href={MAPS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center border border-nv-er bg-nv-er px-4 py-3 text-sm font-semibold text-[#0b0c0e] transition-colors duration-150 hover:bg-[#ea7d65]"
        >
          Find Nearest 24h Emergency Vet
        </a>
        <button
          type="button"
          onClick={onOpenHandoff}
          className="inline-flex items-center justify-center border border-nv-border bg-nv-surface px-4 py-3 text-sm font-medium text-nv-text transition-colors duration-150 hover:bg-nv-surface-2 cursor-pointer"
        >
          Print 1-Page Vet Handoff
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-nv-warn/50 bg-nv-bg p-4 space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-wider text-nv-warn">
            DO NOT
          </h3>
          <ul className="space-y-2 text-sm text-nv-text list-disc pl-4">
            {triage.what_not_to_do.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="border border-nv-border bg-nv-bg p-4 space-y-3">
          <h3 className="font-mono text-xs uppercase tracking-wider text-nv-muted">
            Bring Strip / Bottle / Packaging
          </h3>
          <div className="space-y-2">
            {PACKAGING_ITEMS.map((item) => {
              const isChecked = Boolean(checked[item.id]);
              return (
                <label
                  key={item.id}
                  className="flex items-start gap-3 text-sm text-nv-text cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleItem(item.id)}
                    className="mt-0.5 h-4 w-4 accent-[#d99b38] shrink-0"
                  />
                  <span className={isChecked ? "line-through text-nv-muted" : ""}>
                    {item.label}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {triage.safe_steps_tonight.length > 0 && (
        <div className="border border-nv-border bg-nv-bg p-4 space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-wider text-nv-muted">
            Safe Steps En Route
          </h3>
          <ul className="space-y-1 text-sm text-nv-text list-disc pl-4">
            {triage.safe_steps_tonight.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {triage.citations.length > 0 && (
        <div className="pt-2 border-t border-nv-border/70 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono uppercase text-nv-muted">Sources:</span>
          {triage.citations.map((cid) => {
            const card = getCardMeta(cid);
            return card ? (
              <a
                key={cid}
                href={card.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="border border-nv-border bg-nv-bg px-2 py-1 font-mono text-nv-text transition-colors duration-150 hover:border-nv-warn"
              >
                {cid} ({card.source_org})
              </a>
            ) : (
              <span
                key={cid}
                className="border border-nv-border bg-nv-bg px-2 py-1 font-mono text-nv-muted"
              >
                {cid}
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
