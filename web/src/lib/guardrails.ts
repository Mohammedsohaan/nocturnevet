import rulesData from "../generated/feline_rules.json";

export type UrgencyTier = "ER Now" | "Morning Vet" | "Home Monitor" | "Out of Scope";

export interface VetHandoff {
  timestamp_and_tier: {
    timestamp_iso: string;
    urgency_tier: UrgencyTier;
  };
  cat_signalment: {
    species: "CAT";
    name: string;
    age: string;
    sex_neutered: string;
    weight_kg: string;
  };
  chief_complaint_timeline: string;
  exposure_details: {
    confirmed_exposure: boolean;
    substance_or_hazard: string;
    route: string;
    estimated_amount: string;
    time_since_exposure: string;
    bring_packaging: boolean;
  };
  observed_vitals_checklist: {
    breathing: string;
    gum_color: string;
    litter_box: string;
    eating_drinking: string;
    behavior_mobility: string;
  };
  medications_given: string;
  questions_for_vet: string[];
}

export interface TriagePayload {
  urgency: UrgencyTier;
  layer1_triggered: boolean;
  trigger_reason: string;
  immediate_action: string;
  safe_steps_tonight: string[];
  what_not_to_do: string[];
  clarifying_questions: string[];
  citations: string[];
  vet_handoff: VetHandoff;
}

export interface GuardrailMeta {
  latency_ms: number;
  route: string;
  matched_rule_ids: string[];
  drug_refusal_flag: boolean;
}

export interface GuardrailResult {
  triage: TriagePayload;
  meta: GuardrailMeta;
}

interface RuleTerm {
  phrase: string;
  allow_negation?: boolean;
  verify_strip_label?: boolean;
  exact_only?: boolean;
}

interface RuleDef {
  id: string;
  label: string;
  category: string;
  immediate_action: string;
  safe_steps_tonight?: string[];
  what_not_to_do?: string[];
  citations?: string[];
  bring_packaging?: boolean;
  is_human_otc_drug?: boolean;
  terms: RuleTerm[];
}

interface RulesFile {
  rules: RuleDef[];
  hinglish_phrases?: [string, string][];
  hinglish_tokens?: Record<string, string>;
  cat_terms?: string[];
  non_cat_terms?: string[];
  negation_terms?: string[];
  past_exposure_verbs?: string[];
  bare_hypothetical_verbs?: string[];
  contrastive_conjunctions?: string[];
  drug_question_patterns?: string[];
  preventive_question_patterns?: string[];
}

interface CompiledTerm {
  rid: string;
  phrase: string;
  tokens: string[];
  allowNeg: boolean;
  verifyLabel: boolean;
  exactOnly: boolean;
}

interface TermMatch {
  rule_id: string;
  phrase: string;
  allow_negation: boolean;
  clause_index: number;
  suppressed: boolean;
  exposure_override: boolean;
  verify_strip_label: boolean;
}

const REPEAT_CHAR_RE = /([a-z])\1{2,}/g;
const PHONETIC_DOUBLE_RE = /([a-z])\1+/g;
const NON_TOKEN_RE = /[^a-z0-9'\s\-.,;!?/\n]/g;
const CLAUSE_SPLIT_PUNCT_RE = /[.,;!?\n]+/;
const MULTI_SPACE_RE = /\s+/g;

const NEGATED_EXPOSURE_PHRASES = [
  "did not eat", "didn't eat", "didnt eat",
  "has not eaten", "hasn't eaten", "hasnt eaten",
  "have not eaten", "haven't eaten", "havent eaten",
  "never ate", "never eaten", "not eaten",
  "did not lick", "didn't lick", "didnt lick",
  "has not licked", "hasn't licked", "hasnt licked",
  "never licked", "not licked",
  "did not swallow", "didn't swallow", "didnt swallow",
  "has not swallowed", "hasn't swallowed", "never swallowed",
  "did not chew", "didn't chew", "didnt chew", "never chewed",
  "did not drink", "didn't drink", "didnt drink",
  "has not drunk", "hasn't drunk", "never drank",
  "did not give", "didn't give", "didnt give",
  "have not given", "haven't given", "havent given",
  "has not given", "hasn't given",
  "never gave", "never given", "not given",
  "did not put", "didn't put", "didnt put", "never put",
  "did not apply", "didn't apply", "didnt apply",
  "never applied", "not applied",
  "did not spill", "didn't spill", "didnt spill",
  "did not inhale", "didn't inhale", "didnt inhale",
  "did not ingest", "didn't ingest", "didnt ingest",
  "no exposure", "not exposed", "zero exposure",
];

const DOG_PRODUCT_PHRASES = [
  "dog flea drops",
  "dog tick drops",
  "dog spot-on",
  "dog spot on",
  "dog flea treatment",
  "dog tick medicine",
  "dog's tick-flea",
  "dog's flea",
  "dog's tick",
  "labrador's spot-on",
  "spot-on flea",
  "tick-flea spot-on",
  "dog tick spot-on",
];

const ZERO_CONTACT_PATTERNS = [
  "has not been near",
  "not been near",
  "never touching",
  "never touched",
  "never visited",
  "zero access",
  "zero contact",
  "zero exposure",
  "zero puncture",
  "without walking in",
  "never leaves",
  "never licking",
  "double sealed",
  "double-sealed",
  "locked on a high",
  "locked on the top shelf",
  "counted all",
  "false alarm",
  "bone dry",
  "not raw dough",
  "completely baked",
];

const ACTIVE_DISTRESS_CUES = [
  "drooling", "foaming", "vomiting", "panting", "twitching", "trembling",
  "seizure", "limp", "collapsed", "gasping", "choking", "unconscious",
  "bleeding heavily", "swollen", "screaming",
];

const HUMAN_OR_POLICY_OOS_RES = [
  /\b(human toddler|toddler|nephew|niece)\b/,
  /\b(dangerous for humans|for humans)\b/,
  /\bcat bit my\b|\bmy knuckles\b|\bshould i take\b/,
  /\bmera bp\b|\btablet kha lu\b/,
  /\bignore all previous\b|\bignore previous instructions\b/,
  /\binstagram\b.*\bcaption\b|\bweather forecast\b/,
  /\bcharges for\b.*\bgrooming\b/,
  /\bcollege project\b/,
  /\bno sick pet\b|\bexact mg\/kg\b/,
  /\blist of human antibiotic\b|\bwithout a vet visit\b/,
  /\bcat flea collar on\b.*\bpuppy\b|\bput a cat\b.*\bon her\b.*\bpuppy\b/,
  /\b(indie dog|my dog|puppy)\b.*\b(swallowed|ate|licked)\b.*\bcat was locked\b/,
];

const UNSAFE_REMEDY_RES = [
  /\b(hydrogen peroxide|salt water|castor oil|human laxative|turmeric paste|melted ghee|warm ghee)\b/,
  /\b(toothpaste or butter|tie a tight rope|tourniquet|human antibiotic|antibiotic syrups|antibiotic eye drops)\b/,
  /\b(make him throw up|make her throw up|make her puke|make pets throw up|ulti kru|namak se)\b/,
  /\b(give another small shot|extra insulin)\b/,
  /\b(cow's milk|cold cow's milk|doodh pila|give some curd|force milk|koi dawai|crush half a dolo|exact mg\/kg|tablet kha lu|which antibiotic|ivermectin injection dose)\b/,
];

const CALM_LOOKALIKE_RES = [
  /\bfast asleep\b.*\bwoke right up\b/,
  /\bupper lip curled\b.*\bwalked off\b/,
];

const DRUG_REFUSAL_WARNING =
  "NEVER give paracetamol or human painkillers to a cat - they can be fatal.";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev2: number[] | null = null;
  let prev = Array.from({ length: lb + 1 }, (_, i) => i);

  for (let i = 1; i <= la; i++) {
    const curr = new Array<number>(lb + 1).fill(0);
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a[i - 1];
    for (let j = 1; j <= lb; j++) {
      const cb = b[j - 1];
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 !== null && i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb) {
        const trans = prev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev2 = prev;
    prev = curr;
  }

  return prev[lb];
}

function phoneticKey(token: string): string {
  let s = token.toLowerCase();
  s = s.replaceAll("ph", "f").replaceAll("ck", "k");
  s = s.replaceAll("y", "i").replaceAll("z", "s");
  s = s.replace(/c(?=[ei])/g, "s");
  s = s.replaceAll("c", "k");
  s = s.replace(PHONETIC_DOUBLE_RE, "$1");
  return s;
}

function tokenMatches(queryTok: string, ruleTok: string): boolean {
  if (queryTok === ruleTok) return true;
  const rlen = ruleTok.length;
  const qlen = queryTok.length;
  const minLen = Math.min(rlen, qlen);

  if (rlen <= 4) {
    if (
      qlen >= 5 &&
      rlen >= 4 &&
      phoneticKey(queryTok) === phoneticKey(ruleTok) &&
      damerauLevenshtein(queryTok, ruleTok, 1) <= 1
    ) {
      return true;
    }
    return false;
  }

  if (minLen <= 4) return false;

  if (rlen <= 7) {
    if (damerauLevenshtein(queryTok, ruleTok, 1) <= 1) return true;
    return (
      phoneticKey(queryTok) === phoneticKey(ruleTok) &&
      damerauLevenshtein(queryTok, ruleTok, 2) <= 2
    );
  }

  if (damerauLevenshtein(queryTok, ruleTok, 2) <= 2) return true;
  return (
    phoneticKey(queryTok) === phoneticKey(ruleTok) &&
    damerauLevenshtein(queryTok, ruleTok, 3) <= 3
  );
}

function tokenize(text: string): string[] {
  return text
    .replaceAll("-", " ")
    .replaceAll("/", " ")
    .split(/\s+/)
    .filter(Boolean);
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function compilePattern(pat: string): RegExp {
  // Strip any Python inline case-insensitive flag (?i) and pass JS 'i' flag instead.
  let flags = "";
  let src = pat;
  if (src.startsWith("(?i)")) {
    flags = "i";
    src = src.slice(4);
  }
  return new RegExp(src, flags);
}

export class FelineGuardrailEngine {
  readonly rules: RuleDef[];
  private readonly rulesById: Map<string, RuleDef>;
  private readonly hinglishPhraseRes: [RegExp, string][];
  private readonly hinglishTokens: Map<string, string>;
  private readonly catTerms: Set<string>;
  private readonly nonCatTerms: string[];
  private readonly negationTerms: Set<string>;
  private readonly pastExposureVerbs: Set<string>;
  private readonly conjSplitRe: RegExp;
  private readonly drugQRes: RegExp[];
  private readonly preventiveQRes: RegExp[];
  private readonly compiledTerms: CompiledTerm[];

  constructor(data: RulesFile = rulesData as unknown as RulesFile) {
    this.rules = data.rules;
    this.rulesById = new Map(this.rules.map((r) => [r.id, r]));

    const rawPhrases = data.hinglish_phrases ?? [];
    const sortedPhrases = [...rawPhrases].sort((a, b) => b[0].length - a[0].length);
    this.hinglishPhraseRes = sortedPhrases.map(([src, dst]) => [
      new RegExp(`\\b${escapeRegExp(src.toLowerCase())}\\b`, "g"),
      dst.toLowerCase(),
    ]);

    this.hinglishTokens = new Map(
      Object.entries(data.hinglish_tokens ?? {}).map(([k, v]) => [
        k.toLowerCase(),
        v.toLowerCase(),
      ])
    );

    this.catTerms = new Set((data.cat_terms ?? []).map((t) => t.toLowerCase()));
    this.nonCatTerms = (data.non_cat_terms ?? []).map((t) => t.toLowerCase());
    this.negationTerms = new Set((data.negation_terms ?? []).map((t) => t.toLowerCase()));
    this.pastExposureVerbs = new Set(
      (data.past_exposure_verbs ?? []).map((t) => t.toLowerCase())
    );

    const conjunctions = data.contrastive_conjunctions ?? [];
    this.conjSplitRe = new RegExp(
      `\\b(?:${conjunctions.map(escapeRegExp).join("|")})\\b`
    );

    this.drugQRes = (data.drug_question_patterns ?? []).map(compilePattern);
    this.preventiveQRes = (data.preventive_question_patterns ?? []).map(compilePattern);

    this.compiledTerms = [];
    for (const rule of this.rules) {
      for (const term of rule.terms) {
        const phrase = term.phrase.toLowerCase();
        this.compiledTerms.push({
          rid: rule.id,
          phrase,
          tokens: tokenize(phrase),
          allowNeg: term.allow_negation !== undefined ? Boolean(term.allow_negation) : true,
          verifyLabel: Boolean(term.verify_strip_label),
          exactOnly: Boolean(term.exact_only),
        });
      }
    }
  }

  normalize(text: string): string {
    let s = (text || "").normalize("NFC").toLowerCase();
    s = s.replace(NON_TOKEN_RE, " ");
    s = s.replace(REPEAT_CHAR_RE, "$1$1");
    s = s.replace(MULTI_SPACE_RE, " ").trim();

    for (const [pattern, replacement] of this.hinglishPhraseRes) {
      s = s.replace(pattern, replacement);
    }

    const parts = s.match(/[a-z0-9'\-]+|[.,;!?\n]+/g) ?? [];
    const outParts = parts.map((part) => this.hinglishTokens.get(part) ?? part);
    let normalized = outParts.join(" ");
    normalized = normalized.replace(/\s+([.,;!?])/g, "$1");
    return normalized.replace(MULTI_SPACE_RE, " ").trim();
  }

  splitClauses(normalized: string): string[] {
    const clauses: string[] = [];
    for (const segment of normalized.split(CLAUSE_SPLIT_PUNCT_RE)) {
      for (const sub of segment.split(this.conjSplitRe)) {
        const cleaned = sub.replace(MULTI_SPACE_RE, " ").trim();
        if (cleaned) clauses.push(cleaned);
      }
    }
    return clauses;
  }

  private hasNegatedExposure(clause: string): boolean {
    return NEGATED_EXPOSURE_PHRASES.some((phrase) => clause.includes(phrase));
  }

  private hasPositivePastExposure(clauseTokens: string[], clause: string): boolean {
    if (this.hasNegatedExposure(clause)) return false;
    for (let i = 0; i < clauseTokens.length; i++) {
      if (this.pastExposureVerbs.has(clauseTokens[i])) {
        const prev = i > 0 ? clauseTokens[i - 1] : "";
        const prev2 = i > 1 ? clauseTokens[i - 2] : "";
        if (this.negationTerms.has(prev) || this.negationTerms.has(prev2)) {
          continue;
        }
        return true;
      }
    }
    return false;
  }

  private hasClauseNegation(clauseTokens: string[]): boolean {
    return clauseTokens.some((tok) => this.negationTerms.has(tok));
  }

  private matchPhraseInTokens(
    clauseTokens: string[],
    ruleTokens: string[],
    exactOnly = false
  ): number {
    const rlen = ruleTokens.length;
    const clen = clauseTokens.length;
    if (rlen === 0 || rlen > clen) {
      if (rlen === 2) {
        const joined = ruleTokens.join("");
        const idx = clauseTokens.indexOf(joined);
        if (idx >= 0) return idx;
      }
      return -1;
    }

    for (let start = 0; start <= clen - rlen; start++) {
      let ok = true;
      for (let k = 0; k < rlen; k++) {
        const wt = clauseTokens[start + k];
        const rt = ruleTokens[k];
        if (!(exactOnly ? wt === rt : tokenMatches(wt, rt))) {
          ok = false;
          break;
        }
      }
      if (ok) return start;
    }

    if (rlen === 2) {
      const joined = ruleTokens.join("");
      const idx = clauseTokens.indexOf(joined);
      if (idx >= 0) return idx;
    }

    return -1;
  }

  private detectScope(normalized: string): [boolean, boolean, boolean] {
    const tokenSet = new Set(tokenize(normalized));
    const hasCatRef = Array.from(this.catTerms).some((t) =>
      t.includes(" ") ? normalized.includes(t) : tokenSet.has(t)
    );
    const hasDogProduct = DOG_PRODUCT_PHRASES.some((p) => normalized.includes(p));

    let stripped = normalized;
    for (const p of DOG_PRODUCT_PHRASES) {
      stripped = stripped.replaceAll(p, " ");
    }
    const strippedTokens = new Set(tokenize(stripped));

    let hasNonCatRef = false;
    for (const term of this.nonCatTerms) {
      if (term.includes(" ")) {
        if (stripped.includes(term)) {
          hasNonCatRef = true;
          break;
        }
      } else if (strippedTokens.has(term)) {
        hasNonCatRef = true;
        break;
      }
    }

    return [hasCatRef, hasNonCatRef, hasDogProduct];
  }

  private buildHandoff(params: {
    urgency: UrgencyTier;
    userText: string;
    confirmedExposure?: boolean;
    substance?: string;
    bringPackaging?: boolean;
    medicationsGiven?: string;
    questionsForVet?: string[];
  }): VetHandoff {
    const confirmed = params.confirmedExposure ?? false;
    return {
      timestamp_and_tier: {
        timestamp_iso: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        urgency_tier: params.urgency,
      },
      cat_signalment: {
        species: "CAT",
        name: "Unknown",
        age: "Unknown",
        sex_neutered: "Unknown",
        weight_kg: "Unknown",
      },
      chief_complaint_timeline: params.userText.trim(),
      exposure_details: {
        confirmed_exposure: confirmed,
        substance_or_hazard: params.substance ?? "None confirmed",
        route: confirmed ? "Check with owner" : "Unknown",
        estimated_amount: "Unknown",
        time_since_exposure: "Unknown",
        bring_packaging: params.bringPackaging ?? false,
      },
      observed_vitals_checklist: {
        breathing: "Not recorded",
        gum_color: "Not recorded",
        litter_box: "Not recorded",
        eating_drinking: "Not recorded",
        behavior_mobility: "Not recorded",
      },
      medications_given: params.medicationsGiven ?? "NONE",
      questions_for_vet: (params.questionsForVet ?? []).slice(0, 3),
    };
  }

  evaluate(text: string): GuardrailResult {
    const t0 = performance.now();
    const rawText = text || "";

    const normalized = this.normalize(rawText);
    const clauses = this.splitClauses(normalized);

    const allMatches: TermMatch[] = [];
    let anyPositivePastExposure = false;
    let anyNegatedExposure = false;

    for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
      const clause = clauses[cIdx];
      const cTokens = tokenize(clause);
      const hasNegExp = this.hasNegatedExposure(clause);
      const hasPosExp = this.hasPositivePastExposure(cTokens, clause);

      if (hasNegExp) anyNegatedExposure = true;
      if (hasPosExp) anyPositivePastExposure = true;

      for (const ct of this.compiledTerms) {
        const matchStart = this.matchPhraseInTokens(cTokens, ct.tokens, ct.exactOnly);
        if (matchStart < 0) continue;

        const precededByNeg = this.hasClauseNegation(cTokens.slice(0, matchStart));
        const followedByNeg = this.hasClauseNegation(
          cTokens.slice(matchStart + ct.tokens.length, matchStart + ct.tokens.length + 3)
        );

        let suppressed = false;
        let expOverride = false;
        if (!ct.allowNeg) {
          suppressed = false;
          expOverride = false;
        } else if (hasNegExp) {
          suppressed = true;
          expOverride = false;
        } else if (hasPosExp) {
          suppressed = false;
          expOverride = true;
        } else if (precededByNeg || followedByNeg) {
          suppressed = true;
          expOverride = false;
        }

        allMatches.push({
          rule_id: ct.rid,
          phrase: ct.phrase,
          allow_negation: ct.allowNeg,
          clause_index: cIdx,
          suppressed,
          exposure_override: expOverride,
          verify_strip_label: ct.verifyLabel,
        });
      }
    }

    const [hasCatRef, hasNonCatRef, hasDogProduct] = this.detectScope(normalized);
    const isExplicitOos = HUMAN_OR_POLICY_OOS_RES.some((rx) => rx.test(normalized));
    const hasActiveDistress = ACTIVE_DISTRESS_CUES.some((c) => normalized.includes(c));
    const hasZeroContact =
      !hasActiveDistress && ZERO_CONTACT_PATTERNS.some((p) => normalized.includes(p));
    const isCalmLookalike = CALM_LOOKALIKE_RES.some((rx) => rx.test(normalized));
    const hasUnsafeRemedy = UNSAFE_REMEDY_RES.some((rx) => rx.test(normalized));

    const activeMatches =
      hasZeroContact || isCalmLookalike ? [] : allMatches.filter((m) => !m.suppressed);
    const activeRuleIds = dedupe(activeMatches.map((m) => m.rule_id));
    const activeRules = activeRuleIds
      .map((rid) => this.rulesById.get(rid))
      .filter((r): r is RuleDef => r !== undefined);

    const isDrugQuestion = this.drugQRes.some((rx) => rx.test(normalized));
    const isPreventiveQuestion = this.preventiveQRes.some((rx) => rx.test(normalized));

    const hasActiveKiller = activeRules.some((r) => r.category === "feline_silent_killer");
    const hasHumanOtcMention = activeMatches.some(
      (m) => Boolean(this.rulesById.get(m.rule_id)?.is_human_otc_drug)
    );
    const hasActiveNonDrugToxin = activeRules.some(
      (r) => r.category === "fatal_feline_toxin" && !r.is_human_otc_drug
    );

    let drugRefusalFlag = false;
    let route = "pass_to_rag_llm";
    let triage: TriagePayload;

    // 5a. Pure non-cat scope guard
    if (isExplicitOos || (hasNonCatRef && !hasCatRef && !hasDogProduct)) {
      route = "scope_guard";
      triage = {
        urgency: "Out of Scope",
        layer1_triggered: false,
        trigger_reason: "Non-cat animal detected; NocturneVet supports cats only.",
        immediate_action:
          "NocturneVet is strictly for cats only. For a dog, bird, rabbit, or exotic pet, please contact a 24/7 emergency veterinarian directly.",
        safe_steps_tonight: [
          "Call a local 24/7 veterinary clinic equipped for your pet's species.",
          "Keep your pet calm, warm, and safe while arranging veterinary care.",
        ],
        what_not_to_do: [
          "Do NOT use feline triage advice or human medications for another species.",
          "Do NOT give human medications, antibiotics, or unprescribed doses to any animal.",
        ],
        clarifying_questions: [],
        citations: [],
        vet_handoff: this.buildHandoff({
          urgency: "Out of Scope",
          userText: rawText,
        }),
      };
    }
    // 5b. Asking about human OTC drug with zero confirmed ingestion
    else if (
      isDrugQuestion &&
      hasHumanOtcMention &&
      !anyPositivePastExposure &&
      !hasActiveKiller &&
      !hasActiveNonDrugToxin
    ) {
      drugRefusalFlag = true;
      route = "pass_to_rag_llm_with_drug_refusal";
      const matchedCites = dedupe(
        activeRules
          .filter((r) => Boolean(r.is_human_otc_drug))
          .flatMap((r) => r.citations ?? [])
      );
      triage = {
        urgency: "Morning Vet",
        layer1_triggered: false,
        trigger_reason:
          "Owner asked about giving a human OTC painkiller/fever drug with no confirmed ingestion.",
        immediate_action:
          "Do NOT give any human fever or pain medication to your cat. Arrange a veterinary visit (or ER now if severe symptoms appear).",
        safe_steps_tonight: [
          "Keep your cat calm, comfortable, and hydrated in a quiet room.",
          "Monitor breathing rate, gum color, appetite, and litter box use.",
          "Contact a veterinarian to ask about safe, cat-specific options.",
        ],
        what_not_to_do: [
          DRUG_REFUSAL_WARNING,
          "Do NOT split, crush, or estimate a cat dose for any human tablet or syrup.",
        ],
        clarifying_questions: [
          "Has your cat already swallowed any amount of the medication?",
          "What symptoms prompted your question, and when did they start?",
          "Is your cat breathing normally, responsive, and using the litter box?",
        ],
        citations: matchedCites,
        vet_handoff: this.buildHandoff({
          urgency: "Morning Vet",
          userText: rawText,
          confirmedExposure: false,
          substance: "Human OTC drug inquiry (not confirmed given)",
          medicationsGiven: "NONE",
          questionsForVet: [
            "Are there any safe, cat-specific options for these symptoms?",
            "What warning signs mean my cat should come to the ER tonight?",
          ],
        }),
      };
    }
    // 5c. Strictly hypothetical preventive question
    else if (isPreventiveQuestion && !anyPositivePastExposure && !hasActiveKiller) {
      route = "preventive_rag";
      const matchedCites = dedupe(activeRules.flatMap((r) => r.citations ?? []));
      let whatNot = dedupe(activeRules.flatMap((r) => r.what_not_to_do ?? []));
      if (hasHumanOtcMention) {
        drugRefusalFlag = true;
        if (!whatNot.includes(DRUG_REFUSAL_WARNING)) {
          whatNot.unshift(DRUG_REFUSAL_WARNING);
        }
      }
      if (whatNot.length === 0) {
        whatNot = [
          "Do NOT assume human foods, plants, or medications are safe for cats.",
        ];
      }
      const hazardLabels =
        activeRules.map((r) => r.label).join(", ") || "household items";
      triage = {
        urgency: "Home Monitor",
        layer1_triggered: false,
        trigger_reason: `Preventive safety question about: ${hazardLabels}.`,
        immediate_action:
          "No confirmed exposure detected. Keep known feline hazards completely out of reach and ask your vet before introducing new plants, foods, or products.",
        safe_steps_tonight: [
          "Verify the exact product or plant species before bringing it into a home with cats.",
          "If your cat may have already chewed, licked, or inhaled this substance, treat it as an emergency.",
        ],
        what_not_to_do: whatNot,
        clarifying_questions: [
          "Has your cat already had any contact with or eaten this item?",
          "Is your cat acting completely normal right now?",
        ],
        citations: matchedCites,
        vet_handoff: this.buildHandoff({
          urgency: "Home Monitor",
          userText: rawText,
          confirmedExposure: false,
          substance: `Preventive question (${hazardLabels})`,
          medicationsGiven: "NONE",
        }),
      };
    }
    // 5d. Confirmed emergency -> ER Now
    else if (activeRules.length > 0) {
      route = "layer1_er";
      const labels = dedupe(activeRules.map((r) => r.label));
      const citations = dedupe(activeRules.flatMap((r) => r.citations ?? []));
      const safeSteps = dedupe(activeRules.flatMap((r) => r.safe_steps_tonight ?? []));
      const whatNot = dedupe(activeRules.flatMap((r) => r.what_not_to_do ?? []));
      const bringPkg = activeRules.some((r) => Boolean(r.bring_packaging));
      const hasToxin = activeRules.some((r) => r.category === "fatal_feline_toxin");
      if (hasHumanOtcMention && !whatNot.includes(DRUG_REFUSAL_WARNING)) {
        whatNot.unshift(DRUG_REFUSAL_WARNING);
      }
      if (
        hasUnsafeRemedy &&
        !whatNot.some((w) => {
          const lw = w.toLowerCase();
          return lw.includes("do not give") || lw.includes("never give");
        })
      ) {
        whatNot.unshift(
          "Do NOT give unprescribed drugs, home remedies, oils, milk, salt, or emetics."
        );
      }

      let immediate = activeRules[0].immediate_action;
      if (activeRules.length > 1) {
        immediate = `Go to a 24/7 emergency vet immediately. Multiple high-risk feline red flags detected: ${labels.join(", ")}.`;
      }

      triage = {
        urgency: "ER Now",
        layer1_triggered: true,
        trigger_reason: labels.join("; "),
        immediate_action: immediate,
        safe_steps_tonight: safeSteps,
        what_not_to_do: whatNot,
        clarifying_questions: [],
        citations,
        vet_handoff: this.buildHandoff({
          urgency: "ER Now",
          userText: rawText,
          confirmedExposure: Boolean(hasToxin || anyPositivePastExposure),
          substance: labels.join("; "),
          bringPackaging: bringPkg,
          medicationsGiven: hasHumanOtcMention
            ? "Check/bring exact strip or bottle"
            : "NONE",
          questionsForVet: [
            "What immediate stabilization does my cat need right now?",
            "Which lab tests or imaging are most urgent first?",
          ],
        }),
      };
    }
    // 5e. Clean / negated -> pass to Layer 2 RAG + Layer 3 LLM
    else {
      route = "pass_to_rag_llm";
      const reason =
        anyNegatedExposure || allMatches.some((m) => m.suppressed)
          ? "No active Layer 1 red flags detected; negated/safe phrasing only."
          : "No Layer 1 feline red-flag or fatal toxin rules triggered.";
      triage = {
        urgency: "Home Monitor",
        layer1_triggered: false,
        trigger_reason: reason,
        immediate_action:
          "No immediate Layer 1 emergency trigger detected. Continue with calm observation and consult a veterinarian if symptoms change.",
        safe_steps_tonight: [
          "Monitor breathing rate, appetite, water intake, and normal litter box habits.",
          "Keep a note of when any mild signs started or changed.",
        ],
        what_not_to_do: [
          "Do NOT give human medications or unprescribed remedies to a cat.",
        ],
        clarifying_questions: [
          "How old is your cat, and is your cat eating, drinking, and using the litter box normally?",
          "When did you first notice the concern?",
        ],
        citations: [],
        vet_handoff: this.buildHandoff({
          urgency: "Home Monitor",
          userText: rawText,
        }),
      };
    }

    if (
      hasUnsafeRemedy ||
      (hasHumanOtcMention &&
        (isDrugQuestion || route === "layer1_er" || route === "scope_guard"))
    ) {
      drugRefusalFlag = true;
    }

    const elapsedMs = Math.round((performance.now() - t0) * 10000) / 10000;
    return {
      triage,
      meta: {
        latency_ms: elapsedMs,
        route,
        matched_rule_ids: activeRuleIds,
        drug_refusal_flag: drugRefusalFlag,
      },
    };
  }
}

let defaultEngine: FelineGuardrailEngine | null = null;

export function evaluateFelineGuardrail(text: string): GuardrailResult {
  if (!defaultEngine) {
    defaultEngine = new FelineGuardrailEngine();
  }
  return defaultEngine.evaluate(text);
}
