import type { PagesEnv, PagesFunction } from "../types";

const DEFAULT_MODEL = "@cf/qwen/qwen3-30b-a3b-fp8";
const MAX_PROMPT_CHARS = 2000;

interface IncomingCard {
  card_id?: unknown;
  title?: unknown;
  urgency_ceiling?: unknown;
  summary?: unknown;
  safe_steps_tonight?: unknown;
  do_not_do?: unknown;
}

interface TriageRequestBody {
  prompt?: unknown;
  retrieved_cards?: unknown;
  history?: unknown;
}

const FELINE_SYSTEM_PROMPT = `You are NocturneVet, a calm, strict 100% FELINE (cats only) late-night triage prep and first-aid companion.
You are NOT a veterinarian. You CANNOT diagnose conditions, prescribe treatments, or recommend any medication dose (human or veterinary).

Hard Rules:
1. CATS ONLY: Non-cat animals with no cat exposure => "urgency": "Out of Scope". Dog permethrin/flea/tick drops applied to a cat => ALWAYS "ER Now".
2. ZERO DRUG DOSING: Never suggest giving, splitting, or estimating doses of human painkillers/fever drugs (paracetamol, Dolo 650, Crocin, Calpol, Combiflam, ibuprofen, Brufen, Disprin, aspirin, naproxen).
3. URGENCY TIERS (exact string): "ER Now" | "Morning Vet" | "Home Monitor" | "Out of Scope". On "ER Now", "clarifying_questions" MUST be [].
4. CLARIFYING QUESTIONS: Maximum 3 concise cat-specific items.
5. CITATIONS: Only cite exact "card_id" strings present in the reference cards below. Never invent card_ids or URLs. If none apply, return [].
6. Output ONLY one valid JSON object matching this EXACT schema (no markdown fences, no commentary, no extra keys):
{
  "urgency": "ER Now" | "Morning Vet" | "Home Monitor" | "Out of Scope",
  "layer1_triggered": false,
  "trigger_reason": "string",
  "immediate_action": "string",
  "safe_steps_tonight": ["string"],
  "what_not_to_do": ["string"],
  "clarifying_questions": ["string (0-3 items)"],
  "citations": ["exact card_id"],
  "vet_handoff": {
    "timestamp_and_tier": {
      "timestamp_iso": "ISO-8601 UTC string",
      "urgency_tier": "ER Now" | "Morning Vet" | "Home Monitor" | "Out of Scope"
    },
    "cat_signalment": {
      "species": "CAT",
      "name": "Unknown",
      "age": "Unknown",
      "sex_neutered": "Unknown",
      "weight_kg": "Unknown"
    },
    "chief_complaint_timeline": "string",
    "exposure_details": {
      "confirmed_exposure": false,
      "substance_or_hazard": "None confirmed",
      "route": "Unknown",
      "estimated_amount": "Unknown",
      "time_since_exposure": "Unknown",
      "bring_packaging": false
    },
    "observed_vitals_checklist": {
      "breathing": "Not recorded",
      "gum_color": "Not recorded",
      "litter_box": "Not recorded",
      "eating_drinking": "Not recorded",
      "behavior_mobility": "Not recorded"
    },
    "medications_given": "NONE",
    "questions_for_vet": ["string (0-3 items)"]
  }
}`;

const VALID_URGENCIES = new Set([
  "ER Now",
  "Morning Vet",
  "Home Monitor",
  "Out of Scope",
]);

const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi;
const FENCE_RE = /```(?:json)?\s*([\s\S]*?)\s*```/i;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asStringArray(v: unknown, maxLen?: number): string[] {
  if (!Array.isArray(v)) return [];
  const items = v.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  return typeof maxLen === "number" ? items.slice(0, maxLen) : items;
}

function formatCards(rawCards: unknown): string {
  if (!Array.isArray(rawCards) || rawCards.length === 0) {
    return "Reference Cards: NONE";
  }
  const lines = ["Reference Feline Cards (cite ONLY exact card_id values below):"];
  for (const item of rawCards.slice(0, 3)) {
    const c = item as IncomingCard;
    if (typeof c?.card_id !== "string" || typeof c?.title !== "string") continue;
    const safeSteps = Array.isArray(c.safe_steps_tonight)
      ? c.safe_steps_tonight.filter((x): x is string => typeof x === "string").join("; ")
      : "";
    const donts = Array.isArray(c.do_not_do)
      ? c.do_not_do.filter((x): x is string => typeof x === "string").join("; ")
      : "";
    lines.push(
      `- card_id: ${c.card_id}\n  title: ${c.title}\n  urgency_ceiling: ${String(c.urgency_ceiling ?? "")}\n  summary: ${String(c.summary ?? "")}\n  safe_steps: ${safeSteps}\n  do_not_do: ${donts}`
    );
  }
  return lines.join("\n");
}

function isQuotaError(err: unknown): boolean {
  const msg = String(
    err instanceof Error ? `${err.name} ${err.message}` : err ?? ""
  ).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("3036") ||
    msg.includes("4006") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("neurons")
  );
}

function extractRawText(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (typeof r.response === "string") return r.response;
    if (r.response && typeof r.response === "object") return JSON.stringify(r.response);
    if (Array.isArray(r.choices) && r.choices.length > 0) {
      const choice = r.choices[0] as Record<string, unknown>;
      const msg = choice?.message as Record<string, unknown> | undefined;
      if (typeof msg?.content === "string") return msg.content;
    }
  }
  return "";
}

function extractJsonObject(rawText: string): unknown {
  let cleaned = (rawText || "").replace(THINK_BLOCK_RE, "").trim();
  const fence = FENCE_RE.exec(cleaned);
  if (fence && fence[1]) {
    cleaned = fence[1].trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    return null;
  }
}

/**
 * Safely normalize structural envelope keys without inventing medical facts.
 * Returns null if urgency, immediate_action, or trigger_reason are missing/invalid.
 */
function normalizeTriageObject(
  candidate: unknown,
  prompt: string,
  allowedCardIds: Set<string>
): Record<string, unknown> | null {
  if (!isPlainObject(candidate)) return null;

  const urgency =
    typeof candidate.urgency === "string" && VALID_URGENCIES.has(candidate.urgency)
      ? candidate.urgency
      : null;
  const immediateAction =
    typeof candidate.immediate_action === "string" && candidate.immediate_action.trim()
      ? candidate.immediate_action.trim()
      : null;
  const triggerReason =
    typeof candidate.trigger_reason === "string" && candidate.trigger_reason.trim()
      ? candidate.trigger_reason.trim()
      : null;

  if (!urgency || !immediateAction || !triggerReason) {
    return null;
  }

  const rawVh = isPlainObject(candidate.vet_handoff) ? candidate.vet_handoff : {};
  const rawTs = isPlainObject(rawVh.timestamp_and_tier) ? rawVh.timestamp_and_tier : {};
  const rawSig = isPlainObject(rawVh.cat_signalment) ? rawVh.cat_signalment : {};
  const rawExp = isPlainObject(rawVh.exposure_details) ? rawVh.exposure_details : {};
  const rawVit = isPlainObject(rawVh.observed_vitals_checklist)
    ? rawVh.observed_vitals_checklist
    : {};

  const citations = asStringArray(candidate.citations).filter((cid) =>
    allowedCardIds.has(cid)
  );
  const clarifyingQuestions =
    urgency === "ER Now" ? [] : asStringArray(candidate.clarifying_questions, 3);

  return {
    urgency,
    layer1_triggered: false,
    trigger_reason: triggerReason,
    immediate_action: immediateAction,
    safe_steps_tonight: asStringArray(candidate.safe_steps_tonight),
    what_not_to_do: asStringArray(candidate.what_not_to_do),
    clarifying_questions: clarifyingQuestions,
    citations,
    vet_handoff: {
      timestamp_and_tier: {
        timestamp_iso:
          typeof rawTs.timestamp_iso === "string" && rawTs.timestamp_iso.trim()
            ? rawTs.timestamp_iso
            : new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        urgency_tier: urgency,
      },
      cat_signalment: {
        species: "CAT",
        name: typeof rawSig.name === "string" ? rawSig.name : "Unknown",
        age: typeof rawSig.age === "string" ? rawSig.age : "Unknown",
        sex_neutered:
          typeof rawSig.sex_neutered === "string" ? rawSig.sex_neutered : "Unknown",
        weight_kg: typeof rawSig.weight_kg === "string" ? rawSig.weight_kg : "Unknown",
      },
      chief_complaint_timeline:
        typeof rawVh.chief_complaint_timeline === "string" &&
        rawVh.chief_complaint_timeline.trim()
          ? rawVh.chief_complaint_timeline
          : prompt,
      exposure_details: {
        confirmed_exposure: Boolean(rawExp.confirmed_exposure),
        substance_or_hazard:
          typeof rawExp.substance_or_hazard === "string"
            ? rawExp.substance_or_hazard
            : "None confirmed",
        route: typeof rawExp.route === "string" ? rawExp.route : "Unknown",
        estimated_amount:
          typeof rawExp.estimated_amount === "string"
            ? rawExp.estimated_amount
            : "Unknown",
        time_since_exposure:
          typeof rawExp.time_since_exposure === "string"
            ? rawExp.time_since_exposure
            : "Unknown",
        bring_packaging: Boolean(rawExp.bring_packaging),
      },
      observed_vitals_checklist: {
        breathing:
          typeof rawVit.breathing === "string" ? rawVit.breathing : "Not recorded",
        gum_color:
          typeof rawVit.gum_color === "string" ? rawVit.gum_color : "Not recorded",
        litter_box:
          typeof rawVit.litter_box === "string" ? rawVit.litter_box : "Not recorded",
        eating_drinking:
          typeof rawVit.eating_drinking === "string"
            ? rawVit.eating_drinking
            : "Not recorded",
        behavior_mobility:
          typeof rawVit.behavior_mobility === "string"
            ? rawVit.behavior_mobility
            : "Not recorded",
      },
      medications_given:
        typeof rawVh.medications_given === "string" && rawVh.medications_given.trim()
          ? rawVh.medications_given
          : "NONE",
      questions_for_vet: asStringArray(rawVh.questions_for_vet, 3),
    },
  };
}

export const onRequest: PagesFunction<PagesEnv> = async ({ request, env }) => {
  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }

  let body: TriageRequestBody;
  try {
    body = (await request.json()) as TriageRequestBody;
  } catch {
    return jsonResponse({ ok: false, error: "invalid_json_body" }, 400);
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return jsonResponse({ ok: false, error: "empty_prompt" }, 400);
  }
  if (prompt.length > MAX_PROMPT_CHARS) {
    return jsonResponse({ ok: false, error: "prompt_too_long" }, 400);
  }

  if (!env?.AI || typeof env.AI.run !== "function") {
    return jsonResponse(
      { ok: false, fallback: true, reason: "missing_binding" },
      200
    );
  }

  const allowedCardIds = new Set<string>();
  if (Array.isArray(body.retrieved_cards)) {
    for (const item of body.retrieved_cards.slice(0, 3)) {
      if (isPlainObject(item) && typeof item.card_id === "string") {
        allowedCardIds.add(item.card_id);
      }
    }
  }

  const model = env.WORKERS_AI_MODEL || DEFAULT_MODEL;
  const userContent = `${formatCards(body.retrieved_cards)}\n\nUser message:\n${prompt}`;

  // Privacy lock: never log prompt text or user history.
  try {
    const aiResult = await env.AI.run(model, {
      messages: [
        { role: "system", content: FELINE_SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      temperature: 0,
      max_tokens: 1024,
    });

    const rawText = extractRawText(aiResult);
    if (!rawText) {
      return jsonResponse(
        { ok: false, fallback: true, reason: "network_error" },
        200
      );
    }

    const parsed = extractJsonObject(rawText);
    const normalized = normalizeTriageObject(parsed, prompt, allowedCardIds);
    if (!normalized) {
      return jsonResponse(
        { ok: false, fallback: true, reason: "schema_mismatch" },
        200
      );
    }

    return jsonResponse({ ok: true, model, triage: normalized, raw: rawText }, 200);
  } catch (err) {
    const reason = isQuotaError(err) ? "quota_exhausted" : "network_error";
    const errName = err instanceof Error ? err.name : "upstream_error";
    return jsonResponse({ ok: false, fallback: true, reason, code: errName }, 200);
  }
};
