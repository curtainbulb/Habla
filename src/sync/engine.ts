import { createBackup, serializeBackup, type Backup } from "../store/backup";
import type { HablaDatabase } from "../store/database";
import { mergeAppendOnly, mergeRecords } from "./conflict";
import type { SyncAdapter, SyncResult } from "./types";

// serializeBackup is re-exported here only so adapters that want to log/
// debug a snapshot don't need a second import path; unused by the engine
// itself (push sends the structured Backup, not its JSON string).
export { serializeBackup };

function mergeBackups(local: Backup, remote: Backup): { merged: Backup; unresolved: string[] } {
  const entries = mergeRecords(local.entries, remote.entries, (record) => record.updatedAt);
  const sentences = mergeRecords(local.sentences, remote.sentences, (record) => record.updatedAt);
  const cards = mergeRecords(local.cards, remote.cards, (record) => record.updatedAt);
  const reviewLogs = mergeAppendOnly(local.reviewLogs, remote.reviewLogs);

  const merged: Backup = {
    format: "habla-backup",
    version: 1,
    exportedAt: Date.now(),
    entries: entries.merged,
    sentences: sentences.merged,
    cards: cards.merged,
    reviewLogs: reviewLogs.merged,
  };
  const unresolved = [...entries.unresolved, ...sentences.unresolved, ...cards.unresolved, ...reviewLogs.unresolved];
  return { merged, unresolved };
}

/**
 * Pulls whatever the adapter has stored, merges it with the local database
 * (last-write-wins per record via sync/conflict.ts), writes the merge back
 * to IndexedDB, then pushes the merged snapshot so the remote side catches
 * up too. First run for a fresh adapter (pull() returns null) just pushes
 * the local snapshot and reports nothing pulled.
 */
export async function syncNow(db: HablaDatabase, adapter: SyncAdapter): Promise<SyncResult> {
  const local = await createBackup(db);
  const remote = await adapter.pull();

  if (!remote) {
    await adapter.push(local);
    return { unresolvedConflicts: [], pulledChanges: false };
  }

  const { merged, unresolved } = mergeBackups(local, remote);

  await db.transaction("rw", [db.entries, db.sentences, db.cards, db.reviewLogs], async () => {
    await Promise.all([
      db.entries.bulkPut(merged.entries),
      db.sentences.bulkPut(merged.sentences),
      db.cards.bulkPut(merged.cards),
      db.reviewLogs.bulkPut(merged.reviewLogs),
    ]);
  });

  await adapter.push(merged);
  return { unresolvedConflicts: unresolved, pulledChanges: true };
}
