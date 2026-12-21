import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHablaDatabase, type HablaDatabase } from "./database";
import { createBackup, importBackup, serializeBackup } from "./backup";
import type { Entry, ReviewCard, Sentence } from "../core/model";

let db: HablaDatabase;

const now = Date.now();
const ENTRY_1 = "11111111-1111-4111-8111-111111111111";
const SENTENCE_1 = "22222222-2222-4222-8222-222222222222";
const CARD_1 = "33333333-3333-4333-8333-333333333333";
const MISSING_ENTRY = "99999999-9999-4999-8999-999999999999";

function makeEntry(id: string): Entry {
  return { id, source: "Tengo un gato.", createdAt: now, updatedAt: now, status: "complete", doNotSend: false, stage: 0, dialect: "es-419" };
}

function makeSentence(id: string, entryId: string): Sentence {
  return {
    id,
    entryId,
    source: "journal",
    idx: 0,
    english: "I have a cat.",
    simplified_english: "I have a cat.",
    dropped_note: "",
    spanish: "Tengo un gato.",
    gloss: [],
    register_alternatives: [],
    dialect_notes: [],
    vocab: [],
    stage: 0,
    dialect: "es-419",
    createdAt: now,
    updatedAt: now,
    promptVersion: "p1",
    model: "test-model",
    confirmed: true,
    flagged: false,
    validation: { unverifiedForms: [], stageViolations: [], dialectViolations: [], orthographyNotes: [] },
  };
}

function makeCard(id: string, sentenceId: string): ReviewCard {
  return {
    id,
    sentenceId,
    kind: "recall",
    stage: 0,
    dialect: "es-419",
    confirmed: true,
    suspended: false,
    createdAt: now,
    updatedAt: now,
    dueAt: now,
    stability: 1,
    difficulty: 1,
    elapsedDays: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReviewAt: null,
  };
}

beforeEach(async () => {
  db = createHablaDatabase();
  await db.open();
});

afterEach(async () => {
  db.close();
  indexedDB.deleteDatabase("habla-local");
});

describe("backup round-trip", () => {
  it("restores an identical entry/sentence/card set into an empty database", async () => {
    await db.entries.put(makeEntry(ENTRY_1));
    await db.sentences.put(makeSentence(SENTENCE_1, ENTRY_1));
    await db.cards.put(makeCard(CARD_1, SENTENCE_1));
    const backup = await createBackup(db);
    const serialized = serializeBackup(backup);
    db.close();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase("habla-local");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });

    const fresh = createHablaDatabase();
    await fresh.open();
    const added = await importBackup(fresh, serialized);
    expect(added).toBe(1);
    expect(await fresh.entries.count()).toBe(1);
    expect(await fresh.sentences.count()).toBe(1);
    expect(await fresh.cards.count()).toBe(1);
    const restoredEntry = await fresh.entries.get(ENTRY_1);
    expect(restoredEntry?.source).toBe("Tengo un gato.");
    fresh.close();
    db = fresh;
  });

  it("rejects a backup containing a duplicate entry id", async () => {
    const entry = makeEntry(ENTRY_1);
    const backup = await createBackup(db);
    const corrupted = { ...backup, entries: [entry, entry] };
    await expect(importBackup(db, serializeBackup(corrupted))).rejects.toThrow(/repeats record ID/);
  });

  it("rejects a backup when a local record with the same id differs (conflict), and changes nothing", async () => {
    await db.entries.put(makeEntry(ENTRY_1));
    const incoming = { ...makeEntry(ENTRY_1), source: "Different text." };
    const backup = await createBackup(db);
    const withConflict = { ...backup, entries: [incoming] };
    await expect(importBackup(db, serializeBackup(withConflict))).rejects.toThrow(/conflicts with local record/);
    const unchanged = await db.entries.get(ENTRY_1);
    expect(unchanged?.source).toBe("Tengo un gato.");
  });

  it("is idempotent: importing the same backup twice adds nothing the second time", async () => {
    await db.entries.put(makeEntry(ENTRY_1));
    await db.sentences.put(makeSentence(SENTENCE_1, ENTRY_1));
    const backup = await createBackup(db);
    const serialized = serializeBackup(backup);
    const first = await importBackup(db, serialized);
    const second = await importBackup(db, serialized);
    expect(first).toBe(0);
    expect(second).toBe(0);
    expect(await db.entries.count()).toBe(1);
  });

  it("rejects malformed JSON", async () => {
    await expect(importBackup(db, "{not valid json")).rejects.toThrow(/not valid JSON/);
  });

  it("rejects a sentence referencing a missing entry", async () => {
    const backup = await createBackup(db);
    const broken = { ...backup, sentences: [makeSentence(SENTENCE_1, MISSING_ENTRY)] };
    await expect(importBackup(db, serializeBackup(broken))).rejects.toThrow(/without its entry/);
  });
});
