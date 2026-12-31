import { getCardMeta, type TriageRunResult } from "../lib/triageClient";

interface VetHandoffSheetProps {
  result: TriageRunResult;
  onClose: () => void;
}

export function VetHandoffSheet({ result, onClose }: VetHandoffSheetProps) {
  const { triage } = result;
  const h = triage.vet_handoff;

  return (
    <div
      data-testid="vet-handoff-sheet"
      className="print-sheet border border-nv-border bg-nv-surface text-nv-text p-4 sm:p-6 space-y-4"
    >
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-nv-border pb-3">
        <span className="font-mono text-xs uppercase tracking-wider text-nv-muted">
          1-Page Print Preview (Black-on-White Print Mode)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="border border-nv-warn bg-nv-warn px-4 py-2 font-mono text-xs uppercase tracking-wider text-[#0b0c0e] font-semibold cursor-pointer"
          >
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="border border-nv-border bg-nv-bg px-4 py-2 font-mono text-xs uppercase tracking-wider text-nv-text cursor-pointer"
          >
            Close Preview
          </button>
        </div>
      </div>

      <div className="print-content space-y-3">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-nv-border pb-2 print-border">
          <div>
            <h2 className="text-lg font-semibold">
              NocturneVet: 1-Page Morning Vet Handoff Sheet
            </h2>
            <p className="text-xs font-mono print-muted text-nv-muted">
              Species: {h.cat_signalment.species} · Timestamp: {h.timestamp_and_tier.timestamp_iso}
            </p>
          </div>
          <div className="border border-nv-border px-2 py-1 font-mono text-xs font-semibold uppercase print-border">
            Tier: {h.timestamp_and_tier.urgency_tier}
          </div>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="border border-nv-border p-3 space-y-1 print-border">
            <h3 className="font-mono uppercase tracking-wider font-semibold">
              Owner Reported Symptoms
            </h3>
            <p>{h.chief_complaint_timeline || "Not provided"}</p>
          </div>
          <div className="border border-nv-border p-3 space-y-1 print-border">
            <h3 className="font-mono uppercase tracking-wider font-semibold">
              Exposure &amp; Medications
            </h3>
            <p>
              Confirmed exposure: {h.exposure_details.confirmed_exposure ? "YES" : "NO"} ·
              Hazard: {h.exposure_details.substance_or_hazard}
            </p>
            <p>
              Bring packaging: {h.exposure_details.bring_packaging ? "YES" : "NO"} ·
              Meds given: {h.medications_given}
            </p>
          </div>
        </section>

        <section className="border border-nv-border p-3 text-xs space-y-1 print-border">
          <h3 className="font-mono uppercase tracking-wider font-semibold">
            Observed Vitals Checklist (Fill In Before Visit)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
            <div>Breathing: {h.observed_vitals_checklist.breathing}</div>
            <div>Gums: {h.observed_vitals_checklist.gum_color}</div>
            <div>Litter: {h.observed_vitals_checklist.litter_box}</div>
            <div>Eating: {h.observed_vitals_checklist.eating_drinking}</div>
            <div>Mobility: {h.observed_vitals_checklist.behavior_mobility}</div>
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="border border-nv-border p-3 space-y-1 print-border">
            <h3 className="font-mono uppercase tracking-wider font-semibold">
              Safe Steps / Action Taken
            </h3>
            <p>{triage.immediate_action}</p>
            <ul className="list-disc pl-4 space-y-0.5 pt-1">
              {triage.safe_steps_tonight.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="border border-nv-border p-3 space-y-1 print-border">
            <h3 className="font-mono uppercase tracking-wider font-semibold">
              Do-Not Warnings &amp; Questions for Vet
            </h3>
            <ul className="list-disc pl-4 space-y-0.5">
              {triage.what_not_to_do.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            {h.questions_for_vet.length > 0 && (
              <div className="pt-2">
                <div className="font-mono uppercase font-semibold">Questions:</div>
                <ol className="list-decimal pl-4 space-y-0.5">
                  {h.questions_for_vet.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </section>

        {triage.citations.length > 0 && (
          <section className="border border-nv-border p-3 text-xs space-y-1 print-border">
            <h3 className="font-mono uppercase tracking-wider font-semibold">
              Grounded Reference Citations
            </h3>
            <ul className="space-y-0.5 font-mono">
              {triage.citations.map((cid) => {
                const card = getCardMeta(cid);
                return (
                  <li key={cid}>
                    {cid}: {card ? card.source_url : "Verified local card"}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <footer className="border-t border-nv-border pt-2 text-[11px] font-mono print-border print-muted text-nv-muted">
          Non-diagnostic disclaimer: Feline-only triage prep aid. Not a veterinarian. Cannot diagnose, prescribe, or calculate medication doses.
        </footer>
      </div>
    </div>
  );
}
