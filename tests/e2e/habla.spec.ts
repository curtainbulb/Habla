import { expect, test } from "@playwright/test";

async function skipSetup(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Build Spanish from your real life." })).toBeVisible();
  await page.getByRole("button", { name: "Skip setup" }).click();
  await expect(page.getByRole("heading", { name: "Tell me about your day." })).toBeVisible();
}

test("first run leads to the typed capture path and theme control", async ({ page }) => {
  await skipSetup(page);
  await expect(page.getByLabel("Today, in your words")).toBeVisible();
  await expect(page.getByText("Choose a provider in Settings.")).toBeVisible();
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("draft count updates as the entry is typed", async ({ page }) => {
  await skipSetup(page);
  const entry = "I made breakfast and walked by the river.";
  await page.getByLabel("Today, in your words").fill(entry);
  await expect(page.getByText(`${entry.length} / 2,000`)).toBeVisible();
});

test("entry is translated, explicitly confirmed, and reviewed with undo", async ({ page }) => {
  const result = {
    sentences: [{
      idx: 0,
      simplified_english: "I like coffee.",
      dropped_note: "",
      spanish: "Me gusta el café.",
      gloss: [],
      register_alternatives: [],
      dialect_notes: [],
      vocab: [],
      confidence: 0.8,
    }],
  };
  await page.route("https://api.openai.com/v1/models", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [{ id: "fixture-model" }] }) });
  });
  await page.route("https://api.openai.com/v1/chat/completions", async (route) => {
    const event = { choices: [{ delta: { content: JSON.stringify(result) } }] };
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-cache" }, body: `data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n` });
  });
  await skipSetup(page);
  await page.goto("/#/settings/providers");
  await page.getByLabel("Provider", { exact: true }).selectOption("openai");
  await page.getByLabel("API key").fill("test-key-only");
  await page.getByRole("button", { name: "Save key" }).click();
  await page.getByLabel("Model ID").fill("fixture-model");
  await page.getByRole("button", { name: "List models" }).click();
  await expect(page.getByText("Connected. 1 model listed.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save provider settings" }).click();
  await page.goto("/#/");
  await page.getByLabel("Today, in your words").fill("I like coffee.");
  await page.getByRole("button", { name: "Begin entry" }).click();
  await expect(page.getByRole("heading", { name: "One line at a time." })).toBeVisible();
  await page.getByRole("button", { name: "Reveal Spanish" }).click();
  await expect(page.getByText("Me gusta el café.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "I checked · add to review" }).click();
  await page.goto("/#/review");
  await expect(page.getByText("I like coffee.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Reveal answer/ }).click();
  await page.getByRole("button", { name: /Good/ }).click();
  // Confirming a sentence queues a recall and a cloze card, so the session has
  // a second card; stop here to reach the session summary after one rating.
  await page.getByRole("button", { name: "Stop here" }).click();
  await expect(page.getByRole("heading", { name: "1 card reviewed." })).toBeVisible();
  await page.getByRole("button", { name: "Undo last rating" }).click();
  await expect(page.getByText("I like coffee.", { exact: true })).toBeVisible();
});

test("pattern drafts require reveal and confirmation before review", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/#/progress");
  const card = page.locator(".pattern-card").first();
  const addButton = card.getByRole("button", { name: "Checked · add to review" });
  await expect(addButton).toBeDisabled();
  await card.getByRole("button", { name: "Reveal answer" }).click();
  await expect(card.getByText("Tengo café.", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Checked · add to review" }).click();
  await expect(card.getByRole("button", { name: "Added to review" })).toBeDisabled();
  await page.goto("/#/review");
  // Firefox/WebKit can take longer than Chromium to resolve the Dexie read
  // after navigation; the default 5s expect timeout is occasionally too
  // tight for them in CI even though the write itself already completed.
  await expect(page.getByText("I have coffee.", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Experimental pattern; not reviewed by a native speaker.", { exact: true })).toBeVisible();
});

test("backup import merges new records without removing local review data", async ({ page }) => {
  await skipSetup(page);
  await page.goto("/#/progress");
  const patternCard = page.locator(".pattern-card").first();
  await patternCard.getByRole("button", { name: "Reveal answer" }).click();
  await patternCard.getByRole("button", { name: "Checked · add to review" }).click();
  await expect(patternCard.getByRole("button", { name: "Added to review" })).toBeDisabled();

  const timestamp = Date.now();
  const backup = {
    format: "habla-backup",
    version: 1,
    exportedAt: timestamp,
    entries: [{
      id: "f2df8848-945f-4a37-837b-b453b758d151",
      source: "Imported draft.",
      createdAt: timestamp,
      updatedAt: timestamp,
      status: "draft",
      doNotSend: true,
      stage: 0,
      dialect: "es-419",
    }],
    sentences: [],
    cards: [],
    reviewLogs: [],
  };
  await page.goto("/#/settings/data");
  await page.getByLabel("Import backup").setInputFiles({
    name: "habla-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  // Not getByRole("status"): the app's own "Offline shell is ready." toast is
  // also role=status and can still be on screen here, making that query
  // ambiguous. This text is unique to the import result.
  await expect(page.getByText("Merged 1 new entry.")).toBeVisible();
  await page.goto("/#/");
  await expect(page.getByLabel("Today, in your words")).toHaveValue("Imported draft.");
  await page.goto("/#/review");
  await expect(page.getByText("I have coffee.", { exact: true })).toBeVisible({ timeout: 10_000 });
});

test("layout reflows without horizontal overflow from 320px to desktop", async ({ page }) => {
  await skipSetup(page);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name: "Tell me about your day." })).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalOverflow, `horizontal overflow at ${width}px`).toBe(false);
  }
});
