import { useState } from "react";
import { getCardMeta, type TriageRunResult } from "../lib/triageClient";
import { IconAlert, IconExternal, IconMapPin, IconPrinter } from "./Icons";
import { NearbyVetMap } from "./NearbyVetMap";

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
  const [showMap, setShowMap] = useState(false);
  const { triage, meta } = result;

  function toggleItem(id: string) {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <section
      aria-label="Emergency triage alert"
      data-testid="er-panel"
      className="rounded-xl border border-rose-500/25 border-l-4 border-l-rose-500 bg-[#180E10] p-5 sm:p-6 space-y-5"
    >
      <div className="space-y-2 pb-4 border-b border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-300 tabular-nums">
            <IconAlert className="h-3.5 w-3.5" />
            Layer 1 · {meta.latency_ms.toFixed(2)} ms
          </span>
          {meta.matched_rule_ids.map((rid) => (
            <span
              key={rid}
              className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-[#CBD5E1]"
            >
              {rid}
            </span>
          ))}
        </div>
        <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#FFF5F5]">
          ER NOW: Immediate Vet Care
        </h2>
        <p className="text-sm text-rose-200/90">{triage.trigger_reason}</p>
      </div>

      <p className="text-base font-medium leading-relaxed text-[#FFF5F5]">
        {triage.immediate_action}
      </p>

      {/* Primary Action Bar */}
      <div className="flex flex-col sm:flex-row sm:flex-nowrap gap-2">
        <button
          type="button"
          onClick={() => setShowMap((prev) => !prev)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-2 text-xs sm:text-[13px] font-semibold text-white whitespace-nowrap transition-colors duration-150 hover:bg-rose-400 cursor-pointer"
        >
          <IconMapPin className="h-3.5 w-3.5 shrink-0" />
          <span>{showMap ? "Hide Nearby Vets Map" : "Show Nearby Vets Map"}</span>
        </button>
        <button
          type="button"
          onClick={onOpenHandoff}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.08] px-3.5 py-2 text-xs sm:text-[13px] font-medium text-[#F3F5F8] whitespace-nowrap transition-colors duration-150 hover:bg-white/[0.14] cursor-pointer"
        >
          <IconPrinter className="h-3.5 w-3.5 shrink-0" />
          <span>Print 1-Page Vet Handoff</span>
        </button>
        <a
          href={MAPS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.04] px-3.5 py-2 text-xs sm:text-[13px] font-medium text-[#CBD5E1] whitespace-nowrap transition-colors duration-150 hover:bg-white/[0.09] hover:text-[#F3F5F8]"
        >
          <span>Google Maps 24h</span>
          <IconExternal className="h-3.5 w-3.5 shrink-0" />
        </a>
      </div>

      {/* Hybrid In-App Map Drawer (mounts strictly on user click = 0 automatic network calls) */}
      {showMap && <NearbyVetMap />}

      {/* Clean Tonal Clinical Sections (Zero Box-ception) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
        <div className="rounded-lg bg-amber-500/[0.07] p-4 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            DO NOT
          </h3>
          <ul className="space-y-2 text-sm text-[#EDF0F4] list-disc pl-4">
            {triage.what_not_to_do.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg bg-white/[0.03] p-4 space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
            Bring to Vet
          </h3>
          <div className="space-y-1.5">
            {PACKAGING_ITEMS.map((item) => {
              const isChecked = Boolean(checked[item.id]);
              return (
                <label
                  key={item.id}
                  className={`flex items-center gap-3 rounded-md px-2.5 py-2 text-sm cursor-pointer select-none transition-colors duration-150 ${
                    isChecked
                      ? "bg-emerald-500/10 text-[#9AA4B2]"
                      : "bg-white/[0.03] text-[#F3F5F8] hover:bg-white/[0.07]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleItem(item.id)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[11px] font-bold transition-colors duration-150 ${
                      isChecked
                        ? "border-emerald-500 bg-emerald-500 text-[#080A0D]"
                        : "border-white/30 bg-[#080A0D] text-transparent"
                    }`}
                  >
                    ✓
                  </span>
                  <span className={isChecked ? "line-through" : ""}>
                    {item.label}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {triage.safe_steps_tonight.length > 0 && (
        <div className="pt-3 border-t border-white/[0.06] space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA4B2]">
            Safe Steps En Route
          </h3>
          <ul className="space-y-1.5 text-sm text-[#E5E9F0] list-disc pl-4">
            {triage.safe_steps_tonight.map((step, idx) => (
              <li key={idx}>{step}</li>
            ))}
          </ul>
        </div>
      )}

      {triage.citations.length > 0 && (
        <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#9AA4B2] font-medium">Sources:</span>
          {triage.citations.map((cid) => {
            const card = getCardMeta(cid);
            return card ? (
              <a
                key={cid}
                href={card.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-white/[0.05] px-2.5 py-1 font-mono text-[11px] text-[#E5E9F0] transition-colors duration-150 hover:bg-white/[0.1]"
              >
                <span>{cid}</span>
                <span className="font-sans text-[#9AA4B2]">({card.source_org})</span>
                <IconExternal className="h-3 w-3 text-[#9AA4B2]" />
              </a>
            ) : (
              <span
                key={cid}
                className="rounded-md bg-white/[0.05] px-2.5 py-1 font-mono text-[11px] text-[#9AA4B2]"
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
