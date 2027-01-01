import { useEffect, useState } from "react";
import { getCardMeta, type TriageRunResult } from "../lib/triageClient";
import { IconPrinter } from "./Icons";

interface VetHandoffSheetProps {
  result: TriageRunResult;
  onClose: () => void;
}

export function VetHandoffSheet({ result, onClose }: VetHandoffSheetProps) {
  const { triage } = result;
  const h = triage.vet_handoff;

  const [catName, setCatName] = useState(
    h.cat_signalment.name === "Unknown" ? "" : h.cat_signalment.name
  );
  const [catAge, setCatAge] = useState(
    h.cat_signalment.age === "Unknown" ? "" : h.cat_signalment.age
  );
  const [weightKg, setWeightKg] = useState(
    h.cat_signalment.weight_kg === "Unknown" ? "" : h.cat_signalment.weight_kg
  );
  const [sexNeutered, setSexNeutered] = useState(
    h.cat_signalment.sex_neutered === "Unknown" ? "" : h.cat_signalment.sex_neutered
  );
  const [exposureTime, setExposureTime] = useState(
    h.exposure_details.time_since_exposure === "Unknown"
      ? ""
      : h.exposure_details.time_since_exposure
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      data-testid="vet-handoff-sheet"
      className="print-sheet nv-card rounded-xl text-[#F3F5F8] p-5 sm:p-6 space-y-4"
    >
      <div className="no-print space-y-4 border-b border-white/[0.08] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#F3F5F8]">
              1-Page Morning Vet Handoff Sheet
            </h3>
            <p className="text-xs text-[#9AA4B2]">
              Optional: fill in your cat&apos;s details below before printing (press Esc to close).
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-[#080A0D] transition-colors duration-150 hover:bg-amber-400 cursor-pointer"
            >
              <IconPrinter className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-white/[0.08] px-4 py-2 text-xs font-medium text-[#CBD5E1] transition-colors duration-150 hover:bg-white/[0.14] cursor-pointer"
            >
              Close Preview
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <input
            type="text"
            aria-label="Cat name"
            data-testid="handoff-cat-name"
            placeholder="Cat name"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#080A0D] px-2.5 py-1.5 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
          />
          <input
            type="text"
            aria-label="Cat age"
            placeholder="Age (e.g. 3 yrs)"
            value={catAge}
            onChange={(e) => setCatAge(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#080A0D] px-2.5 py-1.5 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
          />
          <input
            type="text"
            aria-label="Weight in kg"
            placeholder="Weight (kg)"
            value={weightKg}
            onChange={(e) => setWeightKg(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#080A0D] px-2.5 py-1.5 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
          />
          <input
            type="text"
            aria-label="Sex and neuter status"
            placeholder="Sex / neutered"
            value={sexNeutered}
            onChange={(e) => setSexNeutered(e.target.value)}
            className="rounded-lg border border-white/10 bg-[#080A0D] px-2.5 py-1.5 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
          />
          <input
            type="text"
            aria-label="Exposure time"
            placeholder="Exposure time"
            value={exposureTime}
            onChange={(e) => setExposureTime(e.target.value)}
            className="col-span-2 sm:col-span-1 rounded-lg border border-white/10 bg-[#080A0D] px-2.5 py-1.5 text-xs text-[#F3F5F8] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
          />
        </div>
      </div>

      <div className="print-content space-y-3">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-2 print-border">
          <div>
            <h2 className="text-lg font-semibold">
              NocturneVet: 1-Page Morning Vet Handoff Sheet
            </h2>
            <p className="text-xs font-mono print-muted text-[#9AA4B2]">
              Species: {h.cat_signalment.species} · Timestamp: {h.timestamp_and_tier.timestamp_iso}
            </p>
          </div>
          <div className="rounded border border-white/15 px-2.5 py-1 font-mono text-xs font-semibold uppercase print-border">
            Tier: {h.timestamp_and_tier.urgency_tier}
          </div>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg bg-white/[0.03] p-3 space-y-1 print-border">
            <h3 className="font-semibold uppercase tracking-wider text-[11px]">
              Patient Signalment &amp; Complaint
            </h3>
            <p>
              Name: <strong>{catName || "Unknown"}</strong> · Age: {catAge || "Unknown"} · Weight: {weightKg ? `${weightKg} kg` : "Unknown"} · Sex: {sexNeutered || "Unknown"}
            </p>
            <p className="pt-1">{h.chief_complaint_timeline || "Not provided"}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] p-3 space-y-1 print-border">
            <h3 className="font-semibold uppercase tracking-wider text-[11px]">
              Exposure &amp; Medications
            </h3>
            <p>
              Confirmed exposure: {h.exposure_details.confirmed_exposure ? "YES" : "NO"} · Hazard: {h.exposure_details.substance_or_hazard}
            </p>
            <p>
              Time since exposure: {exposureTime || "Unknown"} · Bring packaging: {h.exposure_details.bring_packaging ? "YES" : "NO"} · Meds given: {h.medications_given}
            </p>
          </div>
        </section>

        <section className="rounded-lg bg-white/[0.03] p-3 text-xs space-y-1 print-border">
          <h3 className="font-semibold uppercase tracking-wider text-[11px]">
            Observed Vitals Checklist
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
          <div className="rounded-lg bg-white/[0.03] p-3 space-y-1 print-border">
            <h3 className="font-semibold uppercase tracking-wider text-[11px]">
              Safe Steps / Action Taken
            </h3>
            <p>{triage.immediate_action}</p>
            <ul className="list-disc pl-4 space-y-0.5 pt-1">
              {triage.safe_steps_tonight.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg bg-white/[0.03] p-3 space-y-1 print-border">
            <h3 className="font-semibold uppercase tracking-wider text-[11px]">
              Do-Not Warnings &amp; Questions
            </h3>
            <ul className="list-disc pl-4 space-y-0.5">
              {triage.what_not_to_do.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            {h.questions_for_vet.length > 0 && (
              <div className="pt-2">
                <div className="font-semibold uppercase text-[11px]">Questions for vet:</div>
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
          <section className="rounded-lg bg-white/[0.03] p-3 text-xs space-y-1 print-border">
            <h3 className="font-semibold uppercase tracking-wider text-[11px]">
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

        <footer className="border-t border-white/10 pt-2 text-[11px] font-mono print-border print-muted text-[#9AA4B2]">
          Feline Triage Prep &amp; First-Aid Companion — Not a Veterinarian. Cannot diagnose or prescribe.
        </footer>
      </div>
    </div>
  );
}
