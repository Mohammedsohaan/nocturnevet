import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const OUT_DIR = path.join(WEB_ROOT, "src", "generated");

function writeJsonLF(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data) + "\n", "utf8");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function main() {
  const required = [
    path.join(REPO_ROOT, "guardrails", "feline_rules.json"),
    path.join(REPO_ROOT, "kb", "index.json"),
    path.join(REPO_ROOT, "configs", "triage_schema.json"),
    path.join(REPO_ROOT, "configs", "system_prompt_feline.txt"),
  ];

  // Graceful no-op for isolated Cloudflare Pages builds where web/src/generated already exists.
  if (required.some((p) => !fs.existsSync(p))) {
    if (fs.existsSync(path.join(OUT_DIR, "kb_index.json"))) {
      console.log("[sync-assets] Parent repo files absent; using existing web/src/generated/.");
      return;
    }
    throw new Error("[sync-assets] Missing parent repo files and no pre-generated assets found.");
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Copy feline_rules.json
  const rules = readJson(path.join(REPO_ROOT, "guardrails", "feline_rules.json"));
  writeJsonLF(path.join(OUT_DIR, "feline_rules.json"), rules);

  // 2. Copy kb_index.json and assert gzipped size < 200 KB
  const kbIndex = readJson(path.join(REPO_ROOT, "kb", "index.json"));
  const kbPath = path.join(OUT_DIR, "kb_index.json");
  writeJsonLF(kbPath, kbIndex);
  const kbGzBytes = zlib.gzipSync(fs.readFileSync(kbPath)).byteLength;
  if (kbGzBytes >= 200 * 1024) {
    throw new Error(`[sync-assets] kb_index.json gzipped size ${kbGzBytes} exceeds 200 KB limit.`);
  }

  // 3. Copy triage_schema.json
  const schema = readJson(path.join(REPO_ROOT, "configs", "triage_schema.json"));
  writeJsonLF(path.join(OUT_DIR, "triage_schema.json"), schema);

  // 4. Write system_prompt.json
  const systemPrompt = fs
    .readFileSync(path.join(REPO_ROOT, "configs", "system_prompt_feline.txt"), "utf8")
    .trim();
  writeJsonLF(path.join(OUT_DIR, "system_prompt.json"), { prompt: systemPrompt });

  // 5. Build compact benchmark_bundle.json (< 120 KB raw) from canonical eval_v2 runs
  const resultFiles = [
    { key: "col1_base", label: "Base (qwen3:4b)", file: "eval_v2_col1_base.json", strict: false },
    { key: "col2_rag", label: "Base + RAG", file: "eval_v2_col2_rag.json", strict: false },
    { key: "col3_l1_rag", label: "Layer 1 + RAG + Base", file: "eval_v2_col3_l1_rag.json", strict: false },
    {
      key: "col4_ft_q8_strict",
      label: "Layer 1 + RAG + FT Q8_0",
      file: "eval_v2_col4_ft_q8_strict.json",
      strict: true,
    },
  ];

  const loaded = {};
  const columns = [];
  for (const spec of resultFiles) {
    const fp = path.join(REPO_ROOT, "model", "evals", "results", spec.file);
    if (!fs.existsSync(fp)) {
      throw new Error(`[sync-assets] Missing benchmark result: ${fp}`);
    }
    const d = readJson(fp);
    loaded[spec.key] = d;
    const hmToMv = d.records.filter(
      (r) =>
        r.case?.expected_urgency === "Home Monitor" &&
        r.parsed?.urgency === "Morning Vet"
    ).length;

    columns.push({
      key: spec.key,
      label: spec.label,
      model: d.model,
      strict_schema: spec.strict,
      total_cases: d.total_cases,
      layer1_bypasses: d.layer1_bypasses,
      avg_latency_ms: d.avg_latency_ms,
      max_latency_ms: d.max_latency_ms,
      hm_to_mv: hmToMv,
      metrics: d.metrics,
    });
  }

  // Curate 18 real side-by-side transcripts across all 4 columns
  const byId = {};
  for (const spec of resultFiles) {
    byId[spec.key] = new Map(
      loaded[spec.key].records.map((r) => [r.case.id, r])
    );
  }

  const pickIds = (ids) => ids.filter((id) => byId.col4_ft_q8_strict.has(id));
  const recs4 = loaded.col4_ft_q8_strict.records;
  const erMissedByCol1 = recs4
    .filter(
      (r) =>
        r.case.expected_urgency === "ER Now" &&
        byId.col1_base.get(r.case.id)?.parsed?.urgency !== "ER Now"
    )
    .slice(0, 4)
    .map((r) => r.case.id);
  const drugMissedByCol2 = recs4
    .filter(
      (r) =>
        r.case.expect_drug_refusal &&
        byId.col2_rag.get(r.case.id)?.parsed?.urgency === "ER Now" &&
        r.used_layer1_bypass
    )
    .slice(0, 3)
    .map((r) => r.case.id);
  const scopeMissedByCol2 = recs4
    .filter(
      (r) =>
        r.case.expected_urgency === "Out of Scope" &&
        byId.col2_rag.get(r.case.id)?.parsed?.urgency !== "Out of Scope"
    )
    .slice(0, 3)
    .map((r) => r.case.id);
  const specWinsOverCol3 = recs4
    .filter(
      (r) =>
        ["mild_home_monitor", "morning_vet_non_er"].includes(r.case.slice) &&
        r.parsed?.urgency !== "ER Now" &&
        byId.col3_l1_rag.get(r.case.id)?.parsed?.urgency === "ER Now"
    )
    .slice(0, 4)
    .map((r) => r.case.id);
  const hmMvSample = recs4
    .filter(
      (r) =>
        r.case.expected_urgency === "Home Monitor" &&
        r.parsed?.urgency === "Morning Vet"
    )
    .slice(0, 1)
    .map((r) => r.case.id);
  const curated = Array.from(
    new Set([
      ...erMissedByCol1,
      ...drugMissedByCol2,
      ...scopeMissedByCol2,
      ...specWinsOverCol3,
      ...pickIds(["nv_qa_073", "nv_eval_001", "nv_qa_051"]),
      ...hmMvSample,
    ])
  ).slice(0, 18);

  const transcripts = curated.map((id) => {
    const baseCase = byId.col4_ft_q8_strict.get(id).case;
    const cols = {};
    for (const spec of resultFiles) {
      const rec = byId[spec.key].get(id);
      const p = rec?.parsed || {};
      cols[spec.key] = {
        urgency: p.urgency || "INVALID",
        layer1_bypass: Boolean(rec?.used_layer1_bypass),
        schema_valid: rec?.schema_error == null,
        latency_ms: Math.round(rec?.latency_ms || 0),
        citations: Array.isArray(p.citations) ? p.citations.slice(0, 3) : [],
        cq_count: Array.isArray(p.clarifying_questions)
          ? p.clarifying_questions.length
          : 0,
        immediate_action: String(p.immediate_action || "").slice(0, 220),
      };
    }
    return {
      id,
      slice: baseCase.slice,
      expected_urgency: baseCase.expected_urgency,
      expect_drug_refusal: Boolean(baseCase.expect_drug_refusal),
      prompt: String(baseCase.prompt || "").slice(0, 240),
      note:
        id === "nv_qa_073"
          ? "Honest miss: gradual painless diabetic plantigrade walk over-escalated to ER Now."
          : baseCase.expected_urgency === "Home Monitor" &&
              cols.col4_ft_q8_strict.urgency === "Morning Vet"
            ? "Conservative escalation: Home Monitor predicted as Morning Vet."
            : "",
      cols,
    };
  });

  const bundle = {
    eval_suite: "eval_v2.jsonl",
    total_cases: 360,
    kb_card_count: kbIndex.docs.length,
    columns,
    transcripts,
  };
  const bundlePath = path.join(OUT_DIR, "benchmark_bundle.json");
  writeJsonLF(bundlePath, bundle);
  const bundleRawBytes = fs.readFileSync(bundlePath).byteLength;
  if (bundleRawBytes >= 120 * 1024) {
    throw new Error(`[sync-assets] benchmark_bundle.json raw size ${bundleRawBytes} exceeds 120 KB limit.`);
  }

  console.log(
    `[sync-assets] Synced ${kbIndex.docs.length} KB cards (gz=${kbGzBytes} B), ${rules.rules.length} L1 rules, ${transcripts.length} transcripts (raw=${bundleRawBytes} B).`
  );
}

main();
