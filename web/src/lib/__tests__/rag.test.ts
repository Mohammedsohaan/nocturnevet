import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { searchCards } from "../rag";
import ragGolden from "../../../tests/fixtures/rag_parity_golden.json";

describe("Layer 2 BM25 RAG Python-vs-TS parity (30 queries)", () => {
  it("matches exact top-3 card_ids on 30/30 queries", () => {
    const mismatches: string[] = [];
    for (const g of ragGolden) {
      const actual = searchCards(g.query, 3).map((c) => c.card_id);
      if (JSON.stringify(actual) !== JSON.stringify(g.top3_card_ids)) {
        mismatches.push(
          `${g.query}: actual=${JSON.stringify(actual)} expected=${JSON.stringify(g.top3_card_ids)}`
        );
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("keeps synced kb_index.json gzipped size under 200 KB", () => {
    const kbPath = path.resolve(__dirname, "../../generated/kb_index.json");
    const gzBytes = zlib.gzipSync(fs.readFileSync(kbPath)).byteLength;
    expect(gzBytes).toBeLessThan(200 * 1024);
  });
});
