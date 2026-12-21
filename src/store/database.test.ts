import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHablaDatabase } from "./database";

const DB_NAME = "habla-local";

async function seedV3Database(): Promise<void> {
  const legacy = new Dexie(DB_NAME);
  legacy.version(1).stores({
    profiles: "&id, updatedAt",
    entries: "&id, createdAt, updatedAt, status, [createdAt+status]",
    sentences: "&id, entryId, idx, [entryId+idx]",
    cards: "&id, sentenceId, entryId, dueAt",
    reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
    caches: "&key, createdAt",
    secrets: "&id, updatedAt",
    usage: "&day",
  });
  legacy.version(2).stores({
    profiles: "&id, updatedAt",
    entries: "&id, createdAt, updatedAt, status, [createdAt+status]",
    sentences: "&id, entryId, idx, [entryId+idx]",
    cards: "&id, sentenceId, entryId, dueAt",
    reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
    caches: "&key, createdAt",
    secrets: "&id, updatedAt",
    usage: "&day",
    meta: "&key",
  });
  legacy.version(3).stores({
    profiles: "&id, updatedAt",
    entries: "&id, createdAt, updatedAt, status, patternId, [createdAt+status]",
    sentences: "&id, entryId, idx, [entryId+idx]",
    cards: "&id, sentenceId, entryId, dueAt",
    reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
    caches: "&key, createdAt",
    secrets: "&id, updatedAt",
    usage: "&day",
    meta: "&key",
  });
  await legacy.open();
  await legacy.table("profiles").put({ id: "default", level: "A0", dialect: "es-419", updatedAt: Date.now() });
  await legacy.table("entries").put({ id: "entry-1", createdAt: Date.now(), updatedAt: Date.now(), status: "complete", level: "A0", dialect: "es-419" });
  await legacy.table("sentences").put({ id: "sentence-1", entryId: "entry-1", idx: 0, spanish: "Tengo café." });
  await legacy.table("cards").put({ id: "card-1", sentenceId: "sentence-1", entryId: "entry-1", dueAt: Date.now() });
  legacy.close();
}

beforeEach(async () => {
  await seedV3Database();
});

afterEach(async () => {
  indexedDB.deleteDatabase(DB_NAME);
});

describe("v4 migration (voice removal, level -> stage, card kind split)", () => {
  it("snapshots pre-migration data under meta rather than discarding it", async () => {
    const db = createHablaDatabase();
    await db.open();
    const snapshot = await db.meta.get("pre-v4-snapshot");
    expect(snapshot).toBeDefined();
    const value = snapshot?.value as { entries: unknown[]; cards: unknown[] };
    expect(value.entries).toHaveLength(1);
    expect(value.cards).toHaveLength(1);
    db.close();
  });

  it("clears live tables rather than leaving v3-shaped rows under the v4 schema", async () => {
    const db = createHablaDatabase();
    await db.open();
    expect(await db.profiles.count()).toBe(0);
    expect(await db.entries.count()).toBe(0);
    expect(await db.sentences.count()).toBe(0);
    expect(await db.cards.count()).toBe(0);
    db.close();
  });

  it("leaves the new schema writable with v4-shaped rows after migration", async () => {
    const db = createHablaDatabase();
    await db.open();
    await db.cards.put({
      id: "new-card",
      sentenceId: "new-sentence",
      kind: "cloze",
      stage: 1,
      dialect: "es-MX",
      confirmed: true,
      suspended: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      dueAt: Date.now(),
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      learningSteps: 0,
      reps: 0,
      lapses: 0,
      state: 0,
      lastReviewAt: null,
    });
    const byKind = await db.cards.where("[sentenceId+kind]").equals(["new-sentence", "cloze"]).first();
    expect(byKind?.id).toBe("new-card");
    db.close();
  });
});
