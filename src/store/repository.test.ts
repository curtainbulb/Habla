import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHablaDatabase, type HablaDatabase } from "./database";
import { LLM_CACHE_RETENTION_MS, clearSyncCredentials, loadSyncCredentials, purgeStaleCache, readLlmCache, saveSyncCredentials, writeLlmCache } from "./repository";
import type { SentenceResult } from "../core/model";

let db: HablaDatabase;

const RESULT: SentenceResult = {
  idx: 0,
  simplified_english: "I have coffee.",
  dropped_note: "",
  spanish: "Tengo café.",
  gloss: [],
  register_alternatives: [],
  dialect_notes: [],
  vocab: [],
};

beforeEach(async () => {
  db = createHablaDatabase();
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe("purgeStaleCache", () => {
  it("evicts cache entries older than the retention window", async () => {
    const now = Date.now();
    await db.caches.put({ key: "stale", result: RESULT, createdAt: now - LLM_CACHE_RETENTION_MS - 1 });
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS, now);
    expect(await readLlmCache(db, "stale")).toBeUndefined();
  });

  it("keeps cache entries within the retention window", async () => {
    const now = Date.now();
    await db.caches.put({ key: "fresh", result: RESULT, createdAt: now - LLM_CACHE_RETENTION_MS + 1000 });
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS, now);
    expect(await readLlmCache(db, "fresh")).toBeDefined();
  });

  it("is idempotent: a second purge with nothing new to evict changes nothing", async () => {
    const now = Date.now();
    await writeLlmCache(db, "a", RESULT);
    await db.caches.put({ key: "b", result: RESULT, createdAt: now - LLM_CACHE_RETENTION_MS - 1 });
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS, now);
    expect(await db.caches.count()).toBe(1);
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS, now);
    expect(await db.caches.count()).toBe(1);
    expect(await readLlmCache(db, "a")).toBeDefined();
  });

  it("unbounded growth without a purge is exactly the gap this closes", async () => {
    const now = Date.now();
    for (let i = 0; i < 50; i += 1) {
      await db.caches.put({ key: `old-${i}`, result: RESULT, createdAt: now - LLM_CACHE_RETENTION_MS - 1000 });
    }
    expect(await db.caches.count()).toBe(50);
    await purgeStaleCache(db, LLM_CACHE_RETENTION_MS, now);
    expect(await db.caches.count()).toBe(0);
  });
});

describe("sync credentials", () => {
  it("returns null when nothing is stored", async () => {
    expect(await loadSyncCredentials(db)).toBeNull();
  });

  it("round-trips a saved credentials blob", async () => {
    const credentials = { adapter: "git" as const, repo: "jane/habla-sync", path: "habla-backup.json", token: "ghp_test" };
    await saveSyncCredentials(db, credentials);
    expect(await loadSyncCredentials(db)).toEqual(credentials);
  });

  it("clears stored credentials", async () => {
    await saveSyncCredentials(db, { adapter: "supabase" as const, projectUrl: "https://x.supabase.co/rest/v1", apiKey: "key", table: "sync", rowId: "default" });
    await clearSyncCredentials(db);
    expect(await loadSyncCredentials(db)).toBeNull();
  });

  it("returns null for a stored value that isn't valid JSON", async () => {
    await db.secrets.put({ id: "sync-credentials", value: "not json", updatedAt: Date.now() });
    expect(await loadSyncCredentials(db)).toBeNull();
  });

  it("returns null for a stored value that doesn't match the schema", async () => {
    await db.secrets.put({ id: "sync-credentials", value: JSON.stringify({ adapter: "unknown" }), updatedAt: Date.now() });
    expect(await loadSyncCredentials(db)).toBeNull();
  });
});
