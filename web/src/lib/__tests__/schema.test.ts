import { describe, expect, it } from "vitest";
import { evaluateFelineGuardrail } from "../guardrails";
import { validateTriagePayload } from "../schema";

describe("triage_schema client validator & sanitizer", () => {
  it("accepts a valid Layer 1 triage payload", () => {
    const { triage } = evaluateFelineGuardrail("my cat chewed a lily leaf");
    const res = validateTriagePayload(triage);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.sanitized?.urgency).toBe("ER Now");
  });

  it("rejects nested vet_handoff.citations raw, but strips and passes when sanitizing", () => {
    const { triage } = evaluateFelineGuardrail("my cat sneezed once near dust");
    const dirty = {
      ...triage,
      vet_handoff: {
        ...triage.vet_handoff,
        citations: ["cat_occasional_sneeze_01"],
      },
    };
    const strictRes = validateTriagePayload(dirty, { sanitize: false });
    expect(strictRes.valid).toBe(false);
    expect(strictRes.errors.some((e) => e.includes("vet_handoff.citations"))).toBe(true);

    const sanitizedRes = validateTriagePayload(dirty, { sanitize: true });
    expect(sanitizedRes.valid).toBe(true);
    expect(sanitizedRes.sanitized?.vet_handoff).not.toHaveProperty("citations");
  });

  it("rejects payloads missing required keys", () => {
    const { triage } = evaluateFelineGuardrail("my cat sneezed once");
    const broken: Record<string, unknown> = { ...triage };
    delete broken.immediate_action;
    const res = validateTriagePayload(broken, { sanitize: true });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes("immediate_action"))).toBe(true);
  });
});
