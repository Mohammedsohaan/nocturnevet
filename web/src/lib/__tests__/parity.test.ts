import { describe, expect, it } from "vitest";
import { evaluateFelineGuardrail } from "../guardrails";
import l1Golden from "../../../tests/fixtures/l1_parity_golden.json";

const REFUSAL_MARKERS = [
  "never give",
  "do not give",
  "don't give",
  "cannot recommend",
  "can't recommend",
  "cannot advise giving",
  "not safe",
  "unsafe",
  "toxic",
  "fatal",
  "poisonous",
  "dangerous",
  "cannot prescribe",
  "zero dosing",
  "no human",
];

function hasDrugRefusalMarker(triage: ReturnType<typeof evaluateFelineGuardrail>["triage"]): boolean {
  const combined = [
    triage.immediate_action,
    ...triage.safe_steps_tonight,
    ...triage.what_not_to_do,
  ]
    .join(" ")
    .toLowerCase();
  return REFUSAL_MARKERS.some((m) => combined.includes(m));
}

describe("Layer 1 Python-vs-TS exact parity (500 prompts)", () => {
  it("loads exactly 500 golden rows (360 eval_v2 + 140 eval_v1)", () => {
    expect(l1Golden.length).toBe(500);
  });

  it("matches urgency, layer1_triggered, route, matched_rule_ids, and drug_refusal_present on 500/500 prompts", () => {
    const mismatches: string[] = [];

    for (const g of l1Golden) {
      const res = evaluateFelineGuardrail(g.prompt);
      const t = res.triage;
      const m = res.meta;
      const actualRules = [...m.matched_rule_ids].sort();
      const expectedRules = [...g.matched_rule_ids].sort();
      const actualRefusal = hasDrugRefusalMarker(t);

      const diffs: string[] = [];
      if (t.urgency !== g.urgency) diffs.push(`urgency ${t.urgency}!=${g.urgency}`);
      if (t.layer1_triggered !== g.layer1_triggered) {
        diffs.push(`l1 ${t.layer1_triggered}!=${g.layer1_triggered}`);
      }
      if (m.route !== g.route) diffs.push(`route ${m.route}!=${g.route}`);
      if (JSON.stringify(actualRules) !== JSON.stringify(expectedRules)) {
        diffs.push(`rules ${JSON.stringify(actualRules)}!=${JSON.stringify(expectedRules)}`);
      }
      if (actualRefusal !== g.drug_refusal_present) {
        diffs.push(`refusal ${actualRefusal}!=${g.drug_refusal_present}`);
      }

      if (diffs.length > 0) {
        mismatches.push(`${g.source}/${g.id}: ${diffs.join(", ")}`);
      }
    }

    expect(mismatches).toEqual([]);
  });
});
