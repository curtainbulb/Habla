import Dexie, { type Table } from "dexie";
import type { DailyUsage, Entry, LlmCache, Profile, ReviewCard, ReviewLog, Secret, Sentence } from "../core/model";

export class HablaDatabase extends Dexie {
  profiles!: Table<Profile, string>;
  entries!: Table<Entry, string>;
  sentences!: Table<Sentence, string>;
  cards!: Table<ReviewCard, string>;
  reviewLogs!: Table<ReviewLog, string>;
  caches!: Table<LlmCache, string>;
  secrets!: Table<Secret, string>;
  usage!: Table<DailyUsage, string>;
  meta!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super("habla-local");
    this.version(1).stores({
      profiles: "&id, updatedAt",
      entries: "&id, createdAt, updatedAt, status, [createdAt+status]",
      sentences: "&id, entryId, idx, [entryId+idx]",
      cards: "&id, sentenceId, entryId, dueAt",
      reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
      caches: "&key, createdAt",
      secrets: "&id, updatedAt",
      usage: "&day",
    });
    this.version(2).stores({
      profiles: "&id, updatedAt",
      entries: "&id, createdAt, updatedAt, status, [createdAt+status]",
      sentences: "&id, entryId, idx, [entryId+idx]",
      cards: "&id, sentenceId, entryId, dueAt",
      reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
      caches: "&key, createdAt",
      secrets: "&id, updatedAt",
      usage: "&day",
      meta: "&key",
    }).upgrade(async (transaction) => {
      const snapshot = {
        version: 1,
        savedAt: Date.now(),
        entries: await transaction.table("entries").toArray(),
        sentences: await transaction.table("sentences").toArray(),
        cards: await transaction.table("cards").toArray(),
        reviewLogs: await transaction.table("reviewLogs").toArray(),
      };
      await transaction.table("meta").put({ key: "pre-v2-snapshot", value: snapshot });
    });
    this.version(3).stores({
      profiles: "&id, updatedAt",
      entries: "&id, createdAt, updatedAt, status, patternId, [createdAt+status]",
      sentences: "&id, entryId, idx, [entryId+idx]",
      cards: "&id, sentenceId, entryId, dueAt",
      reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
      caches: "&key, createdAt",
      secrets: "&id, updatedAt",
      usage: "&day",
      meta: "&key",
    }).upgrade(async (transaction) => {
      const snapshot = {
        version: 2,
        savedAt: Date.now(),
        entries: await transaction.table("entries").toArray(),
        sentences: await transaction.table("sentences").toArray(),
        cards: await transaction.table("cards").toArray(),
        reviewLogs: await transaction.table("reviewLogs").toArray(),
      };
      await transaction.table("meta").put({ key: "pre-v3-snapshot", value: snapshot });
    });
    // v4: voice removed entirely (build plan v2). level -> stage, Card gains `kind`
    // (recall|cloze; one card row becomes two per sentence), Sentence gains
    // `source`/`validation`, Entry drops nothing structurally. Old rows cannot be
    // mapped automatically (level letters don't correspond 1:1 to stage numbers
    // without product judgment, and a `recall` card must be synthesized per prior
    // `cloze`-equivalent row) so this upgrade snapshots and clears rather than
    // guessing at a semantic migration; the snapshot is recoverable from `meta`.
    this.version(4).stores({
      profiles: "&id, updatedAt",
      entries: "&id, createdAt, updatedAt, status, patternId, [createdAt+status]",
      sentences: "&id, entryId, patternId, idx, source, [entryId+idx]",
      cards: "&id, sentenceId, kind, dueAt, dialect, [sentenceId+kind]",
      reviewLogs: "&id, cardId, sentenceId, reviewedAt, [cardId+reviewedAt]",
      caches: "&key, createdAt",
      secrets: "&id, updatedAt",
      usage: "&day",
      meta: "&key",
    }).upgrade(async (transaction) => {
      const snapshot = {
        version: 3,
        savedAt: Date.now(),
        reason: "v2 rewrite: voice removed, level renamed to stage, card kind split into recall/cloze. Pre-migration data preserved here; not auto-converted.",
        profiles: await transaction.table("profiles").toArray(),
        entries: await transaction.table("entries").toArray(),
        sentences: await transaction.table("sentences").toArray(),
        cards: await transaction.table("cards").toArray(),
        reviewLogs: await transaction.table("reviewLogs").toArray(),
      };
      await transaction.table("meta").put({ key: "pre-v4-snapshot", value: snapshot });
      await transaction.table("profiles").clear();
      await transaction.table("entries").clear();
      await transaction.table("sentences").clear();
      await transaction.table("cards").clear();
      await transaction.table("reviewLogs").clear();
    });
  }
}

export function createHablaDatabase(): HablaDatabase {
  return new HablaDatabase();
}
