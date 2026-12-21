import { z } from "zod";
import { CardSchema, EntrySchema, ReviewLogSchema, SentenceSchema } from "../core/model";
import { AppError } from "../core/errors";
import { canonicalJson } from "../sync/conflict";
import { HablaDatabase } from "./database";

export const BackupSchema = z.object({
  format: z.literal("habla-backup"),
  version: z.literal(1),
  exportedAt: z.number().int().nonnegative(),
  entries: z.array(EntrySchema).max(100_000),
  sentences: z.array(SentenceSchema).max(500_000),
  cards: z.array(CardSchema).max(500_000),
  reviewLogs: z.array(ReviewLogSchema).max(2_000_000),
});

export type Backup = z.infer<typeof BackupSchema>;

export async function createBackup(db: HablaDatabase): Promise<Backup> {
  const [entries, sentences, cards, reviewLogs] = await Promise.all([
    db.entries.toArray(),
    db.sentences.toArray(),
    db.cards.toArray(),
    db.reviewLogs.toArray(),
  ]);
  return BackupSchema.parse({ format: "habla-backup", version: 1, exportedAt: Date.now(), entries, sentences, cards, reviewLogs });
}

export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup, null, 2);
}

function findIdConflict<T extends { id: string }>(incoming: T[], existing: Array<T | undefined>): string | undefined {
  const index = incoming.findIndex((item, position) => {
    const local = existing[position];
    return local !== undefined && canonicalJson(local) !== canonicalJson(item);
  });
  return index === -1 ? undefined : incoming[index]?.id;
}

function findDuplicateId<T extends { id: string }>(records: T[]): string | undefined {
  const seen = new Set<string>();
  for (const record of records) {
    if (seen.has(record.id)) return record.id;
    seen.add(record.id);
  }
  return undefined;
}

export async function importBackup(db: HablaDatabase, json: string): Promise<number> {
  if (json.length > 20_000_000) throw new AppError("IMPORT_INVALID", "Backup is larger than 20 MB.");
  let input: unknown;
  try {
    input = JSON.parse(json) as unknown;
  } catch (cause) {
    throw new AppError("IMPORT_INVALID", "Backup is not valid JSON.", { cause });
  }
  const parsed = BackupSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".") || "root";
    throw new AppError("IMPORT_INVALID", `Backup data is invalid at ${path}.`);
  }
  const backup = parsed.data;
  const duplicateId = findDuplicateId(backup.entries)
    ?? findDuplicateId(backup.sentences)
    ?? findDuplicateId(backup.cards)
    ?? findDuplicateId(backup.reviewLogs);
  if (duplicateId) throw new AppError("IMPORT_INVALID", `Backup repeats record ID ${duplicateId}.`);
  const patternIds = backup.entries.map((entry) => entry.patternId).filter((id): id is string => Boolean(id));
  if (new Set(patternIds).size !== patternIds.length) throw new AppError("IMPORT_INVALID", "Backup repeats a practice pattern entry.");
  const entryIds = new Set(backup.entries.map((entry) => entry.id));
  const sentenceIds = new Set(backup.sentences.map((sentence) => sentence.id));
  const cardIds = new Set(backup.cards.map((card) => card.id));
  if (backup.sentences.some((sentence) => sentence.source === "journal" && (!sentence.entryId || !entryIds.has(sentence.entryId)))) {
    throw new AppError("IMPORT_INVALID", "Backup has a journal sentence without its entry.");
  }
  if (backup.cards.some((card) => !sentenceIds.has(card.sentenceId))) {
    throw new AppError("IMPORT_INVALID", "Backup has a review card without its sentence.");
  }
  if (backup.reviewLogs.some((log) => !cardIds.has(log.cardId) || !sentenceIds.has(log.sentenceId))) {
    throw new AppError("IMPORT_INVALID", "Backup has a review log without its card or sentence.");
  }
  const addedEntries = await db.transaction("rw", [db.entries, db.sentences, db.cards, db.reviewLogs], async () => {
    const [existingEntries, existingSentences, existingCards, existingLogs] = await Promise.all([
      db.entries.bulkGet(backup.entries.map((entry) => entry.id)),
      db.sentences.bulkGet(backup.sentences.map((sentence) => sentence.id)),
      db.cards.bulkGet(backup.cards.map((card) => card.id)),
      db.reviewLogs.bulkGet(backup.reviewLogs.map((log) => log.id)),
    ]);
    const conflict = findIdConflict(backup.entries, existingEntries)
      ?? findIdConflict(backup.sentences, existingSentences)
      ?? findIdConflict(backup.cards, existingCards)
      ?? findIdConflict(backup.reviewLogs, existingLogs);
    if (conflict) {
      throw new AppError("IMPORT_CONFLICT", `Backup conflicts with local record ${conflict}. Nothing changed. Export local data first; to restore the backup by itself, delete local data and retry.`);
    }
    const newEntryCount = existingEntries.filter((entry) => entry === undefined).length;
    await Promise.all([
      db.entries.bulkPut(backup.entries),
      db.sentences.bulkPut(backup.sentences),
      db.cards.bulkPut(backup.cards),
      db.reviewLogs.bulkPut(backup.reviewLogs),
    ]);
    return newEntryCount;
  });
  return addedEntries;
}
