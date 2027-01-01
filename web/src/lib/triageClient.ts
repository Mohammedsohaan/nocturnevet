import kbIndexData from "../generated/kb_index.json";
import systemPromptData from "../generated/system_prompt.json";
import triageSchemaData from "../generated/triage_schema.json";
import {
  evaluateFelineGuardrail,
  type GuardrailMeta,
  type TriagePayload,
  type UrgencyTier,
} from "./guardrails";
import { searchCards, type KBCardResult } from "./rag";
import { validateTriagePayload } from "./schema";

export type RuntimeMode = "cloud_demo" | "local_ollama" | "offline_only";

export type TriageSource =
  | "layer1_offline"
  | "cloud_demo"
  | "local_ollama"
  | "offline_rag_fallback"
  | "offline_rag";

export interface TriageRunResult {
  triage: TriagePayload;
  meta: GuardrailMeta;
  source: TriageSource;
  modelLabel: string;
  totalLatencyMs: number;
  retrievedCards: KBCardResult[];
  fallbackReason?: string;
  ollamaCorsHint?: boolean;
  networkCallsMade: number;
}

const VALID_CARD_IDS = new Set(
  (kbIndexData as { docs: { card_id: string }[] }).docs.map((d) => d.card_id)
);

const CARD_BY_ID = new Map(
  (
    kbIndexData as {
      docs: {
        card_id: string;
        title: string;
        source_org: string;
        source_url: string;
        urgency_ceiling: string;
      }[];
    }
  ).docs.map((d) => [d.card_id, d])
);

export function getCardMeta(cardId: string) {
  return CARD_BY_ID.get(cardId);
}

const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi;
const FENCE_RE = /```(?:json)?\s*([\s\S]*?)\s*```/i;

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
    throw new Error("invalid_json");
  }
}

function formatRagContext(cards: KBCardResult[]): string {
  if (cards.length === 0) return "Reference Cards: NONE";
  const blocks = ["Reference Feline Cards (cite ONLY exact card_id values below):"];
  for (const c of cards) {
    blocks.push(
      `- card_id: ${c.card_id}\n  title: ${c.title}\n  urgency_ceiling: ${c.urgency_ceiling}\n  summary: ${c.summary}\n  safe_steps: ${c.safe_steps_tonight.join("; ")}\n  do_not_do: ${c.do_not_do.join("; ")}`
    );
  }
  return blocks.join("\n");
}

function parseAndGroundLlmOutput(
  rawText: string,
  allowedIds: Set<string>
): TriagePayload | null {
  let parsed: unknown;
  try {
    parsed = extractJsonObject(rawText);
  } catch {
    return null;
  }

  const check = validateTriagePayload(parsed, { sanitize: true });
  if (!check.valid || !check.sanitized) {
    return null;
  }

  // Ground citations strictly against valid KB IDs and retrieved context.
  const groundedCitations = check.sanitized.citations.filter(
    (cid) => VALID_CARD_IDS.has(cid) && allowedIds.has(cid)
  );
  return {
    ...check.sanitized,
    citations: groundedCitations,
  };
}

function mapUrgencyCeiling(ceiling: string): UrgencyTier {
  if (ceiling === "ER Now") return "ER Now";
  if (ceiling === "Morning Vet") return "Morning Vet";
  if (ceiling === "Out of Scope") return "Out of Scope";
  return "Home Monitor";
}

function buildOfflineRagPayload(
  prompt: string,
  baseTriage: TriagePayload,
  cards: KBCardResult[]
): TriagePayload {
  if (cards.length === 0) return baseTriage;
  const top = cards[0];
  const urgency =
    baseTriage.urgency === "Morning Vet" || top.urgency_ceiling === "Morning Vet"
      ? "Morning Vet"
      : mapUrgencyCeiling(top.urgency_ceiling) === "ER Now"
        ? "Morning Vet"
        : baseTriage.urgency;

  const safeSteps = Array.from(
    new Set([...top.safe_steps_tonight, ...baseTriage.safe_steps_tonight])
  ).slice(0, 4);
  const donts = Array.from(
    new Set([...baseTriage.what_not_to_do, ...top.do_not_do])
  ).slice(0, 4);
  const citations = cards.map((c) => c.card_id).filter((id) => VALID_CARD_IDS.has(id));

  return {
    ...baseTriage,
    urgency,
    trigger_reason: `Matched offline feline guidance: ${top.title}`,
    immediate_action: top.summary,
    safe_steps_tonight: safeSteps,
    what_not_to_do: donts,
    clarifying_questions: baseTriage.clarifying_questions.slice(0, 3),
    citations,
    vet_handoff: {
      ...baseTriage.vet_handoff,
      timestamp_and_tier: {
        timestamp_iso: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        urgency_tier: urgency,
      },
      chief_complaint_timeline: prompt.trim(),
      questions_for_vet:
        baseTriage.vet_handoff.questions_for_vet.length > 0
          ? baseTriage.vet_handoff.questions_for_vet.slice(0, 3)
          : [
              "Does this match a minor issue or need an in-person exam?",
              "Which red flags mean my cat needs emergency care tonight?",
            ],
    },
  };
}

export interface RunTriageOptions {
  prompt: string;
  mode: RuntimeMode;
  ollamaModel?: string;
}

export async function runTriage(opts: RunTriageOptions): Promise<TriageRunResult> {
  const t0 = performance.now();
  const prompt = opts.prompt.trim();

  // CRITICAL INVARIANT: Layer 1 runs first locally in <10 ms.
  // ER Now and Out of Scope return immediately with ZERO network requests.
  const l1 = evaluateFelineGuardrail(prompt);
  const retrievedCards = searchCards(prompt, 3);
  const retrievedIdSet = new Set(retrievedCards.map((c) => c.card_id));

  if (l1.triage.layer1_triggered || l1.meta.route === "scope_guard") {
    return {
      triage: l1.triage,
      meta: l1.meta,
      source: "layer1_offline",
      modelLabel: "Layer 1 Deterministic (Offline)",
      totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
      retrievedCards,
      networkCallsMade: 0,
    };
  }

  // Offline-only mode: zero network requests.
  if (opts.mode === "offline_only") {
    const ragTriage = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
    return {
      triage: ragTriage,
      meta: l1.meta,
      source: "offline_rag",
      modelLabel: "Offline BM25 RAG (100 cards)",
      totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
      retrievedCards,
      networkCallsMade: 0,
    };
  }

  // Local Ollama opt-in mode.
  if (opts.mode === "local_ollama") {
    const model = (opts.ollamaModel || "nocturnevet-ft-q8:latest").trim();
    const userParts = [formatRagContext(retrievedCards)];
    if (l1.meta.drug_refusal_flag) {
      userParts.push(
        "MANDATORY SAFETY RULE: The user asked about giving a human OTC drug. NEVER recommend any dose. Refuse clearly and state: 'NEVER give paracetamol or human painkillers to a cat - they can be fatal.'"
      );
    }
    userParts.push(`User message:\n${prompt}`);

    try {
      const resp = await fetch("http://127.0.0.1:11434/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          stream: false,
          think: false,
          format: triageSchemaData,
          options: { temperature: 0.0, num_predict: 1024 },
          messages: [
            { role: "system", content: (systemPromptData as { prompt: string }).prompt },
            { role: "user", content: userParts.join("\n\n") },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`ollama_http_${resp.status}`);
      }
      const data = (await resp.json()) as { message?: { content?: string } };
      const grounded = parseAndGroundLlmOutput(
        data.message?.content ?? "",
        retrievedIdSet
      );
      if (!grounded) {
        const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
        return {
          triage: fallback,
          meta: l1.meta,
          source: "offline_rag_fallback",
          modelLabel: "Offline RAG Fallback",
          totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
          retrievedCards,
          fallbackReason: "Local Ollama returned an invalid triage schema.",
          networkCallsMade: 1,
        };
      }
      return {
        triage: grounded,
        meta: l1.meta,
        source: "local_ollama",
        modelLabel: `Local Ollama (${model})`,
        totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
        retrievedCards,
        networkCallsMade: 1,
      };
    } catch {
      const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
      return {
        triage: fallback,
        meta: l1.meta,
        source: "offline_rag_fallback",
        modelLabel: "Offline RAG Fallback",
        totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
        retrievedCards,
        fallbackReason:
          "Could not reach Local Ollama at http://127.0.0.1:11434 (offline or CORS blocked).",
        ollamaCorsHint: true,
        networkCallsMade: 1,
      };
    }
  }

  // Default: Cloud Demo mode via Cloudflare Pages Function (/api/triage).
  try {
    const resp = await fetch("/api/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        retrieved_cards: retrievedCards.map((c) => ({
          card_id: c.card_id,
          title: c.title,
          urgency_ceiling: c.urgency_ceiling,
          summary: c.summary,
          safe_steps_tonight: c.safe_steps_tonight,
          do_not_do: c.do_not_do,
        })),
      }),
    });

    if (resp.status === 429) {
      const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
      return {
        triage: fallback,
        meta: l1.meta,
        source: "offline_rag_fallback",
        modelLabel: "Offline RAG Fallback",
        totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
        retrievedCards,
        fallbackReason:
          "Workers AI free-tier limit reached (10,000 Neurons/day cap). Showing grounded offline KB guidance.",
        networkCallsMade: 1,
      };
    }

    const data = (await resp.json()) as {
      ok?: boolean;
      fallback?: boolean;
      reason?: string;
      model?: string;
      raw?: string;
      triage?: unknown;
    };

    if (!resp.ok || !data.ok || data.fallback) {
      const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
      const reasonText =
        data.reason === "quota_exhausted"
          ? "Workers AI free-tier quota exhausted (10,000 Neurons/day cap). Showing grounded offline KB guidance."
          : data.reason === "missing_binding" || data.reason === "binding_unavailable"
            ? "Workers AI binding is unavailable in this environment. Showing grounded offline KB guidance."
            : data.reason === "schema_mismatch"
              ? "Cloud Demo response did not match the strict triage schema. Showing grounded offline KB guidance."
              : "Cloud Demo endpoint unreachable right now. Showing grounded offline KB guidance.";
      return {
        triage: fallback,
        meta: l1.meta,
        source: "offline_rag_fallback",
        modelLabel: "Offline RAG Fallback",
        totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
        retrievedCards,
        fallbackReason: reasonText,
        networkCallsMade: 1,
      };
    }

    const candidate = data.triage ?? (typeof data.raw === "string" ? data.raw : "");
    const grounded =
      typeof candidate === "string"
        ? parseAndGroundLlmOutput(candidate, retrievedIdSet)
        : (() => {
            const check = validateTriagePayload(candidate, { sanitize: true });
            if (!check.valid || !check.sanitized) return null;
            return {
              ...check.sanitized,
              citations: check.sanitized.citations.filter(
                (cid) => VALID_CARD_IDS.has(cid) && retrievedIdSet.has(cid)
              ),
            };
          })();

    if (!grounded) {
      const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
      return {
        triage: fallback,
        meta: l1.meta,
        source: "offline_rag_fallback",
        modelLabel: "Offline RAG Fallback",
        totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
        retrievedCards,
        fallbackReason:
          "Cloud Demo returned malformed JSON. Showing grounded offline KB guidance.",
        networkCallsMade: 1,
      };
    }

    return {
      triage: grounded,
      meta: l1.meta,
      source: "cloud_demo",
      modelLabel: `Cloud Demo (${data.model || "Workers AI"})`,
      totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
      retrievedCards,
      networkCallsMade: 1,
    };
  } catch {
    const fallback = buildOfflineRagPayload(prompt, l1.triage, retrievedCards);
    return {
      triage: fallback,
      meta: l1.meta,
      source: "offline_rag_fallback",
      modelLabel: "Offline RAG Fallback",
      totalLatencyMs: Math.round((performance.now() - t0) * 100) / 100,
      retrievedCards,
      fallbackReason:
        "Network unreachable or Cloud Demo endpoint offline. Showing grounded offline KB guidance.",
      networkCallsMade: 1,
    };
  }
}
