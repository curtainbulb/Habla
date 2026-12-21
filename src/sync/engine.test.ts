import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHablaDatabase, type HablaDatabase } from "../store/database";
import { createBackup, type Backup } from "../store/backup";
import type { Entry } from "../core/model";
import { syncNow } from "./engine";
import type { SyncAdapter } from "./types";

let db: HablaDatabase;
const now = Date.now();
const ENTRY_1 = "11111111-1111-4111-8111-111111111111";
const ENTRY_2 = "22222222-2222-4222-8222-222222222222";

function makeEntry(id: string, updatedAt: number, source: string): Entry {
  return { id, source, createdAt: now, updatedAt, status: "complete", doNotSend: false, stage: 0, dialect: "es-419" };
}

function fakeAdapter(initial: Backup | null): SyncAdapter & { pushes: Backup[] } {
  let stored = initial;
  const pushes: Backup[] = [];
  return {
    id: "fake",
    label: "Fake",
    pushes,
    async pull() {
      return stored;
    },
    async push(snapshot) {
      pushes.push(snapshot);
      stored = snapshot;
    },
  };
}

beforeEach(async () => {
  db = createHablaDatabase();
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe("syncNow", () => {
  it("pushes the local snapshot and reports nothing pulled when the adapter has nothing stored yet", async () => {
    await db.entries.put(makeEntry(ENTRY_1, now, "local only"));
    const adapter = fakeAdapter(null);

    const result = await syncNow(db, adapter);

    expect(result).toEqual({ unresolvedConflicts: [], pulledChanges: false });
    expect(adapter.pushes).toHaveLength(1);
    expect(adapter.pushes[0]?.entries.map((e) => e.id)).toEqual([ENTRY_1]);
  });

  it("merges a remote-only record into the local database", async () => {
    await db.entries.put(makeEntry(ENTRY_1, now, "local"));
    const remoteOnlyBackup: Backup = {
      format: "habla-backup",
      version: 1,
      exportedAt: now,
      entries: [makeEntry(ENTRY_2, now, "remote")],
      sentences: [],
      cards: [],
      reviewLogs: [],
    };
    const adapter = fakeAdapter(remoteOnlyBackup);

    const result = await syncNow(db, adapter);

    expect(result.pulledChanges).toBe(true);
    expect(result.unresolvedConflicts).toEqual([]);
    const localIds = (await db.entries.toArray()).map((e) => e.id).sort();
    expect(localIds).toEqual([ENTRY_1, ENTRY_2]);
    // Merged snapshot is pushed back so the remote side catches up too.
    expect(adapter.pushes[0]?.entries.map((e) => e.id).sort()).toEqual([ENTRY_1, ENTRY_2]);
  });

  it("resolves a same-id conflict by updatedAt and writes the winner locally", async () => {
    await db.entries.put(makeEntry(ENTRY_1, now, "older local"));
    const newerRemote: Backup = {
      format: "habla-backup",
      version: 1,
      exportedAt: now,
      entries: [makeEntry(ENTRY_1, now + 1000, "newer remote")],
      sentences: [],
      cards: [],
      reviewLogs: [],
    };
    const adapter = fakeAdapter(newerRemote);

    const result = await syncNow(db, adapter);

    expect(result.unresolvedConflicts).toEqual([]);
    const stored = await db.entries.get(ENTRY_1);
    expect(stored?.source).toBe("newer remote");
  });

  it("reports an unresolved conflict when both sides changed with the same updatedAt, and keeps the local value", async () => {
    await db.entries.put(makeEntry(ENTRY_1, now, "local version"));
    const conflictingRemote: Backup = {
      format: "habla-backup",
      version: 1,
      exportedAt: now,
      entries: [makeEntry(ENTRY_1, now, "remote version")],
      sentences: [],
      cards: [],
      reviewLogs: [],
    };
    const adapter = fakeAdapter(conflictingRemote);

    const result = await syncNow(db, adapter);

    expect(result.unresolvedConflicts).toEqual([ENTRY_1]);
    const stored = await db.entries.get(ENTRY_1);
    expect(stored?.source).toBe("local version");
  });

  it("round-trips through createBackup so a second sync with no changes is a no-op merge", async () => {
    await db.entries.put(makeEntry(ENTRY_1, now, "stable"));
    const snapshot = await createBackup(db);
    const adapter = fakeAdapter(snapshot);

    const result = await syncNow(db, adapter);

    expect(result.unresolvedConflicts).toEqual([]);
    expect((await db.entries.toArray()).map((e) => e.id)).toEqual([ENTRY_1]);
  });
});
