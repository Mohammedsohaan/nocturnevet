import kbIndexData from "../generated/kb_index.json";

export interface KBCardResult {
  card_id: string;
  score: number;
  title: string;
  category: string;
  urgency_ceiling: string;
  summary: string;
  safe_steps_tonight: string[];
  do_not_do: string[];
  red_flags_to_escalate: string[];
  source_org: string;
  source_url: string;
  last_verified_date: string;
}

interface IndexDoc {
  card_id: string;
  title: string;
  category: string;
  urgency_ceiling: string;
  summary: string;
  keywords: string[];
  safe_steps_tonight: string[];
  do_not_do: string[];
  red_flags_to_escalate: string[];
  source_org: string;
  source_url: string;
  last_verified_date: string;
  dl: number;
  tf: Record<string, number>;
}

interface KBIndex {
  bm25: { k1: number; b: number; avg_dl: number };
  idf: Record<string, number>;
  hinglish_phrases?: [string, string][];
  hinglish_tokens?: Record<string, string>;
  docs: IndexDoc[];
}

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has",
  "have", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to",
  "was", "were", "will", "with", "my", "your", "our", "me", "i", "she",
  "he", "her", "his", "if", "so", "up", "into", "after", "before", "while",
  "when", "then", "than", "also", "very", "just", "any", "all", "can",
]);

const NON_ALNUM_RE = /[^a-z0-9\s]/g;
const MULTI_SPACE_RE = /\s+/g;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeQuery(
  query: string,
  hinglishPhrases: [string, string][],
  hinglishTokens: Record<string, string>
): [string, string[]] {
  let s = (query || "").normalize("NFC").toLowerCase();
  s = s.replace(NON_ALNUM_RE, " ");
  s = s.replace(MULTI_SPACE_RE, " ").trim();

  const rawTokens = s
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t) && t.length >= 2);

  let mapped = s;
  const sorted = [...hinglishPhrases].sort((a, b) => b[0].length - a[0].length);
  for (const [src, dst] of sorted) {
    const rx = new RegExp(`\\b${escapeRegExp(src.toLowerCase())}\\b`, "g");
    mapped = mapped.replace(rx, dst.toLowerCase());
  }

  const mappedTokens = mapped
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => hinglishTokens[t] ?? t);
  const mappedStr = mappedTokens.join(" ").replace(MULTI_SPACE_RE, " ").trim();
  const filteredMapped = mappedStr
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t) && t.length >= 2);

  const seen = new Set<string>();
  const combined: string[] = [];
  for (const tok of [...filteredMapped, ...rawTokens]) {
    if (!seen.has(tok)) {
      seen.add(tok);
      combined.push(tok);
    }
  }
  return [mappedStr, combined];
}

export function searchCards(
  query: string,
  topK = 3,
  index: KBIndex = kbIndexData as unknown as KBIndex
): KBCardResult[] {
  if (topK <= 0 || !(query || "").trim()) return [];

  const k1 = Number(index.bm25.k1);
  const b = Number(index.bm25.b);
  const avgDl = Number(index.bm25.avg_dl) || 1.0;
  const idf = index.idf;
  const hinglishPhrases = index.hinglish_phrases ?? [];
  const hinglishTokens = index.hinglish_tokens ?? {};

  const [normQuery, qTokens] = normalizeQuery(query, hinglishPhrases, hinglishTokens);
  if (qTokens.length === 0) return [];

  const rawLower = query
    .toLowerCase()
    .replace(NON_ALNUM_RE, " ")
    .replace(MULTI_SPACE_RE, " ")
    .trim();

  const scored: [number, IndexDoc][] = [];

  for (const doc of index.docs) {
    const tf = doc.tf;
    const dl = Number(doc.dl) || 1.0;
    const denomNorm = k1 * (1.0 - b + b * (dl / avgDl));

    let score = 0.0;
    for (const tok of qTokens) {
      const freq = tf[tok] ?? 0;
      if (freq <= 0) continue;
      const w = idf[tok] ?? 0.0;
      score += w * ((freq * (k1 + 1.0)) / (freq + denomNorm));
    }

    const titleLower = doc.title.toLowerCase();
    const kwLower = doc.keywords.map((k) => k.toLowerCase());
    if (rawLower && titleLower.includes(rawLower)) {
      score += 4.0;
    } else if (normQuery && titleLower.includes(normQuery)) {
      score += 3.0;
    }

    for (const kw of kwLower) {
      if (kw.length >= 4 && (rawLower.includes(kw) || normQuery.includes(kw))) {
        score += 2.5;
      }
    }

    if (score > 0.0) {
      scored.push([score, doc]);
    }
  }

  scored.sort((a, bItem) => {
    if (bItem[0] !== a[0]) return bItem[0] - a[0];
    return a[1].card_id.localeCompare(bItem[1].card_id);
  });

  return scored.slice(0, topK).map(([score, doc]) => ({
    card_id: doc.card_id,
    score: Math.round(score * 10000) / 10000,
    title: doc.title,
    category: doc.category,
    urgency_ceiling: doc.urgency_ceiling,
    summary: doc.summary,
    safe_steps_tonight: doc.safe_steps_tonight,
    do_not_do: doc.do_not_do,
    red_flags_to_escalate: doc.red_flags_to_escalate,
    source_org: doc.source_org,
    source_url: doc.source_url,
    last_verified_date: doc.last_verified_date,
  }));
}
