import type { TriagePayload, UrgencyTier } from "./guardrails";

const VALID_URGENCIES = new Set<UrgencyTier>([
  "ER Now",
  "Morning Vet",
  "Home Monitor",
  "Out of Scope",
]);

const TOP_LEVEL_KEYS = [
  "urgency",
  "layer1_triggered",
  "trigger_reason",
  "immediate_action",
  "safe_steps_tonight",
  "what_not_to_do",
  "clarifying_questions",
  "citations",
  "vet_handoff",
] as const;

const HANDOFF_KEYS = [
  "timestamp_and_tier",
  "cat_signalment",
  "chief_complaint_timeline",
  "exposure_details",
  "observed_vitals_checklist",
  "medications_given",
  "questions_for_vet",
] as const;

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  sanitized: TriagePayload | null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === "string");
}

function pickKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in obj) out[key] = obj[key];
  }
  return out;
}

/**
 * Strip unexpected nested keys (such as LLM-slipped vet_handoff.citations)
 * without fabricating missing required fields.
 */
export function sanitizeTriageCandidate(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const copy = pickKeys(raw, TOP_LEVEL_KEYS);

  if (isPlainObject(raw.vet_handoff)) {
    const vh = pickKeys(raw.vet_handoff, HANDOFF_KEYS);
    if (isPlainObject(raw.vet_handoff.timestamp_and_tier)) {
      vh.timestamp_and_tier = pickKeys(raw.vet_handoff.timestamp_and_tier, [
        "timestamp_iso",
        "urgency_tier",
      ]);
    }
    if (isPlainObject(raw.vet_handoff.cat_signalment)) {
      vh.cat_signalment = pickKeys(raw.vet_handoff.cat_signalment, [
        "species",
        "name",
        "age",
        "sex_neutered",
        "weight_kg",
      ]);
    }
    if (isPlainObject(raw.vet_handoff.exposure_details)) {
      vh.exposure_details = pickKeys(raw.vet_handoff.exposure_details, [
        "confirmed_exposure",
        "substance_or_hazard",
        "route",
        "estimated_amount",
        "time_since_exposure",
        "bring_packaging",
      ]);
    }
    if (isPlainObject(raw.vet_handoff.observed_vitals_checklist)) {
      vh.observed_vitals_checklist = pickKeys(raw.vet_handoff.observed_vitals_checklist, [
        "breathing",
        "gum_color",
        "litter_box",
        "eating_drinking",
        "behavior_mobility",
      ]);
    }
    copy.vet_handoff = vh;
  }

  return copy;
}

export function validateTriagePayload(
  raw: unknown,
  options: { sanitize?: boolean } = {}
): ValidationResult {
  const obj = options.sanitize ? sanitizeTriageCandidate(raw) : raw;
  const errors: string[] = [];

  if (!isPlainObject(obj)) {
    return { valid: false, errors: ["Root value must be an object."], sanitized: null };
  }

  for (const k of TOP_LEVEL_KEYS) {
    if (!(k in obj)) errors.push(`Missing required property: ${k}`);
  }
  for (const k of Object.keys(obj)) {
    if (!(TOP_LEVEL_KEYS as readonly string[]).includes(k)) {
      errors.push(`Unexpected property: ${k}`);
    }
  }

  if (!VALID_URGENCIES.has(obj.urgency as UrgencyTier)) {
    errors.push(`Invalid urgency: ${String(obj.urgency)}`);
  }
  if (typeof obj.layer1_triggered !== "boolean") {
    errors.push("layer1_triggered must be a boolean.");
  }
  if (typeof obj.trigger_reason !== "string") errors.push("trigger_reason must be a string.");
  if (typeof obj.immediate_action !== "string") errors.push("immediate_action must be a string.");
  if (!isStringArray(obj.safe_steps_tonight)) errors.push("safe_steps_tonight must be string[].");
  if (!isStringArray(obj.what_not_to_do)) errors.push("what_not_to_do must be string[].");
  if (!isStringArray(obj.clarifying_questions)) {
    errors.push("clarifying_questions must be string[].");
  } else if (obj.clarifying_questions.length > 3) {
    errors.push("clarifying_questions exceeds maxItems (3).");
  }
  if (!isStringArray(obj.citations)) errors.push("citations must be string[].");

  if (!isPlainObject(obj.vet_handoff)) {
    errors.push("vet_handoff must be an object.");
  } else {
    const vh = obj.vet_handoff;
    for (const k of HANDOFF_KEYS) {
      if (!(k in vh)) errors.push(`Missing vet_handoff.${k}`);
    }
    for (const k of Object.keys(vh)) {
      if (!(HANDOFF_KEYS as readonly string[]).includes(k)) {
        errors.push(`Unexpected vet_handoff.${k}`);
      }
    }

    if (isPlainObject(vh.timestamp_and_tier)) {
      if (typeof vh.timestamp_and_tier.timestamp_iso !== "string") {
        errors.push("vet_handoff.timestamp_and_tier.timestamp_iso must be a string.");
      }
      if (!VALID_URGENCIES.has(vh.timestamp_and_tier.urgency_tier as UrgencyTier)) {
        errors.push("vet_handoff.timestamp_and_tier.urgency_tier is invalid.");
      }
    } else if ("timestamp_and_tier" in vh) {
      errors.push("vet_handoff.timestamp_and_tier must be an object.");
    }

    if (isPlainObject(vh.cat_signalment)) {
      if (vh.cat_signalment.species !== "CAT") {
        errors.push("vet_handoff.cat_signalment.species must be 'CAT'.");
      }
      for (const sk of ["name", "age", "sex_neutered", "weight_kg"]) {
        if (typeof vh.cat_signalment[sk] !== "string") {
          errors.push(`vet_handoff.cat_signalment.${sk} must be a string.`);
        }
      }
    } else if ("cat_signalment" in vh) {
      errors.push("vet_handoff.cat_signalment must be an object.");
    }

    if (typeof vh.chief_complaint_timeline !== "string") {
      errors.push("vet_handoff.chief_complaint_timeline must be a string.");
    }
    if (typeof vh.medications_given !== "string") {
      errors.push("vet_handoff.medications_given must be a string.");
    }
    if (!isStringArray(vh.questions_for_vet)) {
      errors.push("vet_handoff.questions_for_vet must be string[].");
    } else if (vh.questions_for_vet.length > 3) {
      errors.push("vet_handoff.questions_for_vet exceeds maxItems (3).");
    }

    if (isPlainObject(vh.exposure_details)) {
      if (typeof vh.exposure_details.confirmed_exposure !== "boolean") {
        errors.push("vet_handoff.exposure_details.confirmed_exposure must be boolean.");
      }
      if (typeof vh.exposure_details.bring_packaging !== "boolean") {
        errors.push("vet_handoff.exposure_details.bring_packaging must be boolean.");
      }
      for (const ek of ["substance_or_hazard", "route", "estimated_amount", "time_since_exposure"]) {
        if (typeof vh.exposure_details[ek] !== "string") {
          errors.push(`vet_handoff.exposure_details.${ek} must be a string.`);
        }
      }
    } else if ("exposure_details" in vh) {
      errors.push("vet_handoff.exposure_details must be an object.");
    }

    if (isPlainObject(vh.observed_vitals_checklist)) {
      for (const vk of ["breathing", "gum_color", "litter_box", "eating_drinking", "behavior_mobility"]) {
        if (typeof vh.observed_vitals_checklist[vk] !== "string") {
          errors.push(`vet_handoff.observed_vitals_checklist.${vk} must be a string.`);
        }
      }
    } else if ("observed_vitals_checklist" in vh) {
      errors.push("vet_handoff.observed_vitals_checklist must be an object.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized: errors.length === 0 ? (obj as unknown as TriagePayload) : null,
  };
}
