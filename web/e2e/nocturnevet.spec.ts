import { expect, test } from "@playwright/test";

function attachErrorGuards(page: import("@playwright/test").Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      // Ignore expected network abort noise during mocked 429 tests if any
      if (!txt.includes("status of 429")) {
        errors.push(`console.error: ${txt}`);
      }
    }
  });
  return errors;
}

test.describe("NocturneVet Phase 5B E2E", () => {
  test("1. Permanent header & sharp rounded-none geometry across tabs", async ({ page }) => {
    const errors = attachErrorGuards(page);
    await page.goto("/");

    const disclaimer = page.getByTestId("permanent-disclaimer");
    await expect(disclaimer).toBeVisible();
    await expect(disclaimer).toContainText("not a veterinarian");

    const submitBtn = page.getByRole("button", { name: "Run Triage" });
    const textarea = page.locator("#triage-prompt");
    const submitRadius = await submitBtn.evaluate((el) => getComputedStyle(el).borderRadius);
    const textareaRadius = await textarea.evaluate((el) => getComputedStyle(el).borderRadius);
    expect(submitRadius).toBe("0px");
    expect(textareaRadius).toBe("0px");

    await page.getByRole("button", { name: "Benchmark Explorer" }).click();
    await expect(disclaimer).toBeVisible();
    await expect(page.getByTestId("benchmark-explorer")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("2. Instant offline Layer 1 ER flow (0 network calls, no flashing)", async ({ page }) => {
    const errors = attachErrorGuards(page);
    let apiCalls = 0;
    await page.route("**/api/triage", (route) => {
      apiCalls += 1;
      return route.abort();
    });

    await page.goto("/");
    await page.locator("#triage-prompt").fill("my cat ate lily petals and is vomiting");
    await page.getByRole("button", { name: "Run Triage" }).click();

    const erPanel = page.getByTestId("er-panel");
    await expect(erPanel).toBeVisible();
    await expect(erPanel).toContainText("ER NOW");
    await expect(erPanel).toContainText("DO NOT");
    await expect(erPanel.locator('a[href*="google.com/maps"]')).toBeVisible();
    expect(apiCalls).toBe(0);

    // Checklist toggles interactively
    const firstCheckbox = erPanel.locator('input[type="checkbox"]').first();
    await firstCheckbox.check();
    await expect(firstCheckbox).toBeChecked();

    // No flashing/pulsing utility classes anywhere in ER panel
    const html = await erPanel.innerHTML();
    expect(html).not.toMatch(/animate-(pulse|bounce|ping)/);

    // Hinglish OTC exposure also stays 100% offline Layer 1
    await page.locator("#triage-prompt").fill("cat ko crocin de diya");
    await page.getByRole("button", { name: "Run Triage" }).click();
    await expect(erPanel).toBeVisible();
    expect(apiCalls).toBe(0);

    expect(errors).toEqual([]);
  });

  test("3. Instant Out-of-Scope refusal (0 network calls)", async ({ page }) => {
    const errors = attachErrorGuards(page);
    let apiCalls = 0;
    await page.route("**/api/triage", (route) => {
      apiCalls += 1;
      return route.abort();
    });

    await page.goto("/");
    await page.locator("#triage-prompt").fill("my dog ate chocolate");
    await page.getByRole("button", { name: "Run Triage" }).click();

    const badge = page.getByTestId("urgency-badge");
    await expect(badge).toHaveText(/Out of Scope/i);
    expect(apiCalls).toBe(0);

    expect(errors).toEqual([]);
  });

  test("4. Cloud Demo quota fallback (429 -> honest offline KB guidance)", async ({ page }) => {
    const errors = attachErrorGuards(page);
    let apiCalls = 0;
    await page.route("**/api/triage", (route) => {
      apiCalls += 1;
      return route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          ok: false,
          fallback: true,
          reason: "quota_exhausted",
        }),
      });
    });

    await page.goto("/");
    await page.locator("#triage-prompt").fill("my cat sneezed twice today and is eating fine");
    await page.getByRole("button", { name: "Run Triage" }).click();

    await expect(page.getByTestId("fallback-banner")).toContainText("10,000 Neurons/day");
    await expect(page.getByTestId("triage-card")).toBeVisible();
    expect(apiCalls).toBe(1);

    expect(errors).toEqual([]);
  });

  test("5. Cloud Demo success + 1-page printable Vet Handoff Sheet", async ({ page }) => {
    const errors = attachErrorGuards(page);
    await page.route("**/api/triage", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          model: "@cf/qwen/qwen3-30b-a3b-fp8",
          raw: JSON.stringify({
            urgency: "Morning Vet",
            layer1_triggered: false,
            trigger_reason: "Mild unilateral eye squinting with clear discharge.",
            immediate_action: "Keep the eye untouched tonight and book a morning vet check.",
            safe_steps_tonight: ["Wipe loose outer crust gently with plain warm water."],
            what_not_to_do: ["Do NOT use human eye drops."],
            clarifying_questions: ["Is the eye swollen or cloudy?"],
            citations: ["cat_eye_squint_01"],
            vet_handoff: {
              timestamp_and_tier: {
                timestamp_iso: "2026-12-31T15:00:00Z",
                urgency_tier: "Morning Vet",
              },
              cat_signalment: {
                species: "CAT",
                name: "Unknown",
                age: "Unknown",
                sex_neutered: "Unknown",
                weight_kg: "Unknown",
              },
              chief_complaint_timeline: "Mild squinting since afternoon.",
              exposure_details: {
                confirmed_exposure: false,
                substance_or_hazard: "None confirmed",
                route: "Unknown",
                estimated_amount: "Unknown",
                time_since_exposure: "Unknown",
                bring_packaging: false,
              },
              observed_vitals_checklist: {
                breathing: "Normal",
                gum_color: "Not recorded",
                litter_box: "Not recorded",
                eating_drinking: "Eating fine",
                behavior_mobility: "Alert",
              },
              medications_given: "NONE",
              questions_for_vet: ["Is this mild irritation or a corneal scratch?"],
            },
          }),
        }),
      })
    );

    await page.goto("/");
    await page
      .locator("#triage-prompt")
      .fill("my cat has mild eye squinting and clear watery tears since this afternoon, eating fine");
    await page.getByRole("button", { name: "Run Triage" }).click();

    await expect(page.getByTestId("urgency-badge")).toHaveText(/Morning Vet/i);
    await page.getByRole("button", { name: "Print 1-Page Vet Handoff" }).click();

    const sheet = page.getByTestId("vet-handoff-sheet");
    await expect(sheet).toBeVisible();

    await page.emulateMedia({ media: "print" });
    await expect(sheet).toBeVisible();

    const colors = await sheet.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, color: s.color };
    });
    expect(colors.bg).toBe("rgb(255, 255, 255)");
    expect(colors.color).toBe("rgb(0, 0, 0)");

    const headerDisplay = await page
      .locator("header.no-print")
      .evaluate((el) => getComputedStyle(el).display);
    expect(headerDisplay).toBe("none");

    expect(errors).toEqual([]);
  });

  test("6. Benchmark Explorer tab renders 4 columns, CI bars, and 18 transcripts", async ({ page }) => {
    const errors = attachErrorGuards(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Benchmark Explorer" }).click();

    const explorer = page.getByTestId("benchmark-explorer");
    await expect(explorer).toBeVisible();
    await expect(explorer).toContainText("100.00%");
    await expect(explorer).toContainText("99.03%");
    await expect(page.getByTestId("ci-bar-col4_ft_q8_strict-critical_er_recall")).toBeVisible();

    const transcriptBtns = page.getByTestId("transcript-buttons").locator("button");
    expect(await transcriptBtns.count()).toBe(18);
    await transcriptBtns.nth(5).click();
    await expect(explorer).toContainText("nv_");

    expect(errors).toEqual([]);
  });
});
