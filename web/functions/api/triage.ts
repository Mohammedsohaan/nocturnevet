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

const FELINE_SYSTEM_PROMPT = [
  "You are NocturneVet, a calm, strict 100% FELINE (cats only) late-night triage prep companion.",
  "You are NOT a veterinarian. You CANNOT diagnose conditions, prescribe treatments, or recommend any medication dose (human or veterinary).",
  "Hard Rules:",
  "1. CATS ONLY: Non-cat animals with no cat exposure => urgency 'Out of Scope'. Dog permethrin/flea drops applied to a cat => ALWAYS 'ER Now'.",
  "2. ZERO DRUG DOSING: Never suggest giving, splitting, or estimating doses of human painkillers/fever drugs (paracetamol, Dolo 650, Crocin, Calpol, Combiflam, ibuprofen, Brufen, Disprin, aspirin, naproxen).",
  "3. URGENCY TIERS: 'ER Now' | 'Morning Vet' | 'Home Monitor' | 'Out of Scope'. On 'ER Now', clarifying_questions must be [].",
  "4. CLARIFYING QUESTIONS: Maximum 3 concise cat-specific items.",
  "5. CITATIONS: Only cite exact card_id strings present in the reference cards. Never invent card_ids or URLs.",
  "6. Return ONLY a single valid JSON object matching the exact triage schema with all 7 vet_handoff blocks and cat_signalment.species='CAT'. No markdown fences or prose outside JSON.",
].join("\n");

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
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
      { ok: false, fallback: true, reason: "binding_unavailable" },
      200
    );
  }

  const model = env.WORKERS_AI_MODEL || DEFAULT_MODEL;
  const userContent = `${formatCards(body.retrieved_cards)}\n\nUser message:\n${prompt}`;

  // Privacy lock: never log prompt text or user history (AI Gateway logging off / zero retention).
  try {
    const aiResult = await env.AI.run(model, {
      messages: [
        { role: "system", content: FELINE_SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
      temperature: 0,
      max_tokens: 1024,
      gateway: { skipCache: true },
    });

    const rawText = extractRawText(aiResult);
    if (!rawText) {
      return jsonResponse(
        { ok: false, fallback: true, reason: "upstream_error" },
        200
      );
    }

    return jsonResponse({ ok: true, model, raw: rawText }, 200);
  } catch (err) {
    const reason = isQuotaError(err) ? "quota_exhausted" : "upstream_error";
    return jsonResponse({ ok: false, fallback: true, reason }, 200);
  }
};
