import type { AppErrorCode } from "../core/errors";
import { validateSentence } from "../core/language";
import { createDefaultProfile, type CardKind, type DailyUsage, type Entry, type LlmCache, type Pattern, type Profile, type ReviewCard, type ReviewLog, type Sentence, type SentenceResult, type ValidationReport } from "../core/model";
import { HablaDatabase } from "./database";
import { createInitialSchedule, scheduleReview } from "../srs/scheduler";
import { SyncCredentialsSchema, type SyncCredentials } from "../sync/types";

export function createId(): string {
  return crypto.randomUUID();
}

const emptyValidation: ValidationReport = { unverifiedForms: [], stageViolations: [], dialectViolations: [], orthographyNotes: [] };

export async function loadProfile(db: HablaDatabase): Promise<Profile> {
  const existing = await db.profiles.get("default");
  if (existing) return existing;
  const profile = createDefaultProfile();
  await db.profiles.put(profile);
  return profile;
}

export async function saveProfile(db: HablaDatabase, profile: Profile): Promise<Profile> {
  const next = { ...profile, updatedAt: Date.now() };
  await db.profiles.put(next);
  return next;
}

export async function saveDraft(db: HablaDatabase, source: string, profile: Profile, doNotSend = false): Promise<Entry> {
  const text = source.slice(0, 2000);
  const existing = await db.entries.where("status").equals("draft").first();
  const now = Date.now();
  const draft: Entry = existing
    ? { ...existing, source: text, updatedAt: now, stage: profile.stage, dialect: profile.dialect, doNotSend }
    : { id: createId(), source: text, createdAt: now, updatedAt: now, status: "draft", doNotSend, stage: profile.stage, dialect: profile.dialect };
  await db.entries.put(draft);
  return draft;
}

export async function startEntry(db: HablaDatabase, source: string, profile: Profile, doNotSend: boolean): Promise<Entry> {
  const now = Date.now();
  const entry: Entry = {
    id: createId(),
    source: source.normalize("NFC").trim().slice(0, 2000),
    createdAt: now,
    updatedAt: now,
    status: "translating",
    doNotSend,
    stage: profile.stage,
    dialect: profile.dialect,
  };
  await db.entries.put(entry);
  await db.entries.where("status").equals("draft").delete();
  return entry;
}

export async function addSentence(
  db: HablaDatabase,
  entry: Entry,
  source: string,
  result: SentenceResult,
  model: string,
  validation: ValidationReport,
): Promise<Sentence> {
  const sentence: Sentence = {
    ...result,
    id: createId(),
    entryId: entry.id,
    source: "journal",
    english: source,
    stage: entry.stage,
    dialect: entry.dialect,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    promptVersion: "p1",
    model,
    confirmed: false,
    flagged: false,
    validation,
  };
  await db.sentences.put(sentence);
  return sentence;
}

export async function addFailedSentence(db: HablaDatabase, entry: Entry, source: string, code: AppErrorCode, idx = 0): Promise<Sentence> {
  const failed: Sentence = {
    idx,
    simplified_english: source,
    dropped_note: "",
    spanish: "",
    gloss: [],
    register_alternatives: [],
    dialect_notes: [],
    vocab: [],
    id: createId(),
    entryId: entry.id,
    source: "journal",
    english: source,
    stage: entry.stage,
    dialect: entry.dialect,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    promptVersion: "p1",
    model: "",
    confirmed: false,
    flagged: false,
    validation: emptyValidation,
    errorCode: code,
  };
  await db.sentences.put(failed);
  return failed;
}

export async function finishEntry(db: HablaDatabase, entryId: string): Promise<Entry | undefined> {
  const entry = await db.entries.get(entryId);
  if (!entry) return undefined;
  const sentences = await db.sentences.where("entryId").equals(entryId).toArray();
  const successCount = sentences.filter((sentence) => !sentence.errorCode).length;
  const next: Entry = {
    ...entry,
    status: successCount === 0 ? "failed" : successCount === sentences.length ? "complete" : "partial",
    updatedAt: Date.now(),
  };
  await db.entries.put(next);
  return next;
}

export async function setEntryStatus(db: HablaDatabase, entryId: string, status: Entry["status"]): Promise<void> {
  const entry = await db.entries.get(entryId);
  if (entry) await db.entries.put({ ...entry, status, updatedAt: Date.now() });
}

export async function listEntries(db: HablaDatabase): Promise<Entry[]> {
  return (await db.entries.orderBy("createdAt").reverse().toArray()).filter((entry) => entry.status !== "draft" && !entry.deletedAt);
}

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export async function listTrashedEntries(db: HablaDatabase): Promise<Entry[]> {
  return (await db.entries.orderBy("createdAt").reverse().toArray()).filter((entry) => Boolean(entry.deletedAt));
}

export async function getEntry(db: HablaDatabase, entryId: string): Promise<Entry | undefined> {
  return db.entries.get(entryId);
}

export async function listSentences(db: HablaDatabase, entryId: string): Promise<Sentence[]> {
  return db.sentences.where("entryId").equals(entryId).sortBy("idx");
}

export async function getSentence(db: HablaDatabase, sentenceId: string): Promise<Sentence | undefined> {
  return db.sentences.get(sentenceId);
}

/** Confirming a sentence queues both card kinds (recall, cloze) per build plan 2.5/5. */
export async function confirmSentence(db: HablaDatabase, sentenceId: string): Promise<ReviewCard[]> {
  return db.transaction("rw", db.sentences, db.cards, async () => {
    const sentence = await db.sentences.get(sentenceId);
    if (!sentence || sentence.errorCode) throw new Error("This sentence cannot be added to review.");
    const now = Date.now();
    const updated: Sentence = { ...sentence, confirmed: true, updatedAt: now };
    await db.sentences.put(updated);
    const kinds: CardKind[] = ["recall", "cloze"];
    const result: ReviewCard[] = [];
    for (const kind of kinds) {
      const existing = await db.cards.where("[sentenceId+kind]").equals([sentenceId, kind]).first();
      if (existing) {
        const next = { ...existing, confirmed: true, updatedAt: now };
        await db.cards.put(next);
        result.push(next);
        continue;
      }
      const initial = createInitialSchedule(now);
      const card: ReviewCard = {
        id: createId(),
        sentenceId,
        kind,
        stage: sentence.stage,
        dialect: sentence.dialect,
        confirmed: true,
        suspended: false,
        createdAt: now,
        updatedAt: now,
        ...initial,
      };
      await db.cards.put(card);
      result.push(card);
    }
    return result;
  });
}

export async function addPatternToReview(db: HablaDatabase, profile: Profile, pattern: Pattern): Promise<boolean> {
  return db.transaction("rw", [db.entries, db.sentences, db.cards], async () => {
    const existing = await db.sentences.where("patternId").equals(pattern.id).first();
    if (existing) return false;

    const now = Date.now();
    const spanish = pattern.spanishByDialect[profile.dialect] ?? pattern.spanishByDialect["es-419"];
    const result: SentenceResult = {
      idx: 0,
      simplified_english: pattern.english,
      dropped_note: "",
      spanish,
      gloss: pattern.gloss.map((g) => ({ es: g.es, en: g.en, lemma: g.es, pos: "" })),
      register_alternatives: [],
      dialect_notes: [],
      vocab: [],
    };
    const sentence: Sentence = {
      ...result,
      id: createId(),
      patternId: pattern.id,
      source: "pattern",
      english: pattern.english,
      stage: pattern.stage,
      dialect: profile.dialect,
      createdAt: now,
      updatedAt: now,
      promptVersion: "pattern-bank-1",
      model: "pattern-bank",
      confirmed: true,
      flagged: false,
      validation: validateSentence(result, pattern.stage, profile.dialect),
    };
    await db.sentences.add(sentence);
    const kinds: CardKind[] = ["recall", "cloze"];
    for (const kind of kinds) {
      const card: ReviewCard = {
        id: createId(),
        sentenceId: sentence.id,
        kind,
        stage: pattern.stage,
        dialect: profile.dialect,
        confirmed: true,
        suspended: false,
        createdAt: now,
        updatedAt: now,
        ...createInitialSchedule(now),
      };
      await db.cards.add(card);
    }
    return true;
  });
}

export async function markSentenceWrong(db: HablaDatabase, sentenceId: string): Promise<void> {
  const sentence = await db.sentences.get(sentenceId);
  if (!sentence) return;
  await db.sentences.put({ ...sentence, flagged: true, updatedAt: Date.now() });
}

export async function dueCards(db: HablaDatabase, now = Date.now()): Promise<ReviewCard[]> {
  const cards = await db.cards.toArray();
  return cards
    .filter((card) => card.confirmed && !card.suspended && card.dueAt <= now)
    .sort(
      (a, b) =>
        a.dueAt - b.dueAt ||
        a.createdAt - b.createdAt ||
        (a.kind === b.kind ? 0 : a.kind === "recall" ? -1 : 1) ||
        a.id.localeCompare(b.id),
    );
}

export async function listCards(db: HablaDatabase): Promise<ReviewCard[]> {
  return db.cards.toArray();
}

export async function reviewCard(
  db: HablaDatabase,
  card: ReviewCard,
  rating: 1 | 2 | 3 | 4,
  ms: number,
): Promise<{ card: ReviewCard; log: ReviewLog }> {
  const now = Date.now();
  const scheduled = scheduleReview(card, rating, now);
  const log: ReviewLog = {
    id: createId(),
    cardId: card.id,
    sentenceId: card.sentenceId,
    reviewedAt: now,
    rating,
    ms,
    elapsedDays: scheduled.elapsedDays,
    scheduledDays: scheduled.scheduledDays,
    previousSchedule: {
      dueAt: card.dueAt,
      stability: card.stability,
      difficulty: card.difficulty,
      elapsedDays: card.elapsedDays,
      scheduledDays: card.scheduledDays,
      learningSteps: card.learningSteps,
      reps: card.reps,
      lapses: card.lapses,
      state: card.state,
      lastReviewAt: card.lastReviewAt,
    },
  };
  const next: ReviewCard = { ...card, ...scheduled.card, updatedAt: now };
  await db.transaction("rw", db.cards, db.reviewLogs, async () => {
    await db.cards.put(next);
    await db.reviewLogs.put(log);
  });
  return { card: next, log };
}

/** Undo the last rating for a card (UX standard, section 17: key U). */
export async function undoLastRating(db: HablaDatabase, cardId: string): Promise<ReviewCard | undefined> {
  return db.transaction("rw", db.cards, db.reviewLogs, async () => {
    const lastLog = await db.reviewLogs.where("cardId").equals(cardId).reverse().sortBy("reviewedAt").then((logs) => logs[0]);
    if (!lastLog) return undefined;
    const card = await db.cards.get(cardId);
    if (!card) return undefined;
    const restored: ReviewCard = { ...card, ...lastLog.previousSchedule, updatedAt: Date.now() };
    await db.cards.put(restored);
    await db.reviewLogs.delete(lastLog.id);
    return restored;
  });
}

export async function deleteEntry(db: HablaDatabase, entryId: string): Promise<void> {
  const entry = await db.entries.get(entryId);
  if (entry) await db.entries.put({ ...entry, deletedAt: Date.now(), updatedAt: Date.now() });
}

export async function restoreEntry(db: HablaDatabase, entryId: string): Promise<void> {
  const entry = await db.entries.get(entryId);
  if (entry) {
    const { deletedAt: _deletedAt, ...rest } = entry;
    await db.entries.put({ ...rest, updatedAt: Date.now() });
  }
}

export async function purgeDeletedEntries(db: HablaDatabase, olderThanMs: number, now = Date.now()): Promise<void> {
  const stale = await db.entries.filter((entry) => Boolean(entry.deletedAt) && now - (entry.deletedAt ?? 0) > olderThanMs).toArray();
  for (const entry of stale) {
    const sentenceIds = (await db.sentences.where("entryId").equals(entry.id).primaryKeys()).map(String);
    await db.transaction("rw", db.entries, db.sentences, db.cards, db.reviewLogs, async () => {
      await db.entries.delete(entry.id);
      await db.sentences.where("entryId").equals(entry.id).delete();
      await db.cards.where("sentenceId").anyOf(sentenceIds).delete();
      if (sentenceIds.length > 0) await db.reviewLogs.where("sentenceId").anyOf(sentenceIds).delete();
    });
  }
}

export const LLM_CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export async function purgeStaleCache(db: HablaDatabase, olderThanMs: number, now = Date.now()): Promise<void> {
  await db.caches.where("createdAt").below(now - olderThanMs).delete();
}

export async function loadSecret(db: HablaDatabase): Promise<string> {
  return (await db.secrets.get("provider-key"))?.value ?? "";
}

export async function saveSecret(db: HablaDatabase, value: string): Promise<void> {
  if (value.trim()) await db.secrets.put({ id: "provider-key", value: value.trim(), updatedAt: Date.now() });
  else await db.secrets.delete("provider-key");
}

export async function hasSecret(db: HablaDatabase): Promise<boolean> {
  return Boolean((await db.secrets.get("provider-key"))?.value);
}

export async function loadSyncCredentials(db: HablaDatabase): Promise<SyncCredentials | null> {
  const stored = await db.secrets.get("sync-credentials");
  if (!stored?.value) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored.value);
  } catch {
    return null;
  }
  const result = SyncCredentialsSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

export async function saveSyncCredentials(db: HablaDatabase, credentials: SyncCredentials): Promise<void> {
  await db.secrets.put({ id: "sync-credentials", value: JSON.stringify(credentials), updatedAt: Date.now() });
}

export async function clearSyncCredentials(db: HablaDatabase): Promise<void> {
  await db.secrets.delete("sync-credentials");
}

export async function readLlmCache(db: HablaDatabase, key: string): Promise<LlmCache | undefined> {
  return db.caches.get(key);
}

export async function writeLlmCache(db: HablaDatabase, key: string, result: SentenceResult): Promise<void> {
  await db.caches.put({ key, result, createdAt: Date.now() });
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function readTodayUsage(db: HablaDatabase): Promise<DailyUsage> {
  return (await db.usage.get(todayUtc())) ?? { day: todayUtc(), inputTokens: 0, outputTokens: 0, estimatedUsd: 0, requests: 0 };
}

export async function addUsage(db: HablaDatabase, inputTokens: number, outputTokens: number, estimatedUsd: number): Promise<DailyUsage> {
  const day = todayUtc();
  const prior = await db.usage.get(day) ?? { day, inputTokens: 0, outputTokens: 0, estimatedUsd: 0, requests: 0 };
  const next: DailyUsage = {
    day,
    inputTokens: prior.inputTokens + Math.max(0, Math.round(inputTokens)),
    outputTokens: prior.outputTokens + Math.max(0, Math.round(outputTokens)),
    estimatedUsd: prior.estimatedUsd + Math.max(0, estimatedUsd),
    requests: prior.requests + 1,
  };
  await db.usage.put(next);
  return next;
}

export async function readReviewLogs(db: HablaDatabase): Promise<ReviewLog[]> {
  return db.reviewLogs.orderBy("reviewedAt").reverse().toArray();
}

const LAST_EXPORT_KEY = "last-export-at";
export const EXPORT_REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export async function recordExport(db: HablaDatabase): Promise<void> {
  await db.meta.put({ key: LAST_EXPORT_KEY, value: Date.now() });
}

/** Returns true when it has been 7+ days since the last export, or since the
 * first entry was created if never exported (risk register #9: "7-day export
 * reminder", kept regardless of persist() status since eviction policy varies
 * by browser and changes over time). Returns false when there is nothing to
 * back up yet. */
export async function shouldRemindExport(db: HablaDatabase, now = Date.now()): Promise<boolean> {
  const entryCount = await db.entries.count();
  if (entryCount === 0) return false;
  const lastExport = await db.meta.get(LAST_EXPORT_KEY);
  if (typeof lastExport?.value === "number") return now - lastExport.value >= EXPORT_REMINDER_INTERVAL_MS;
  const oldestEntry = await db.entries.orderBy("createdAt").first();
  if (!oldestEntry) return false;
  return now - oldestEntry.createdAt >= EXPORT_REMINDER_INTERVAL_MS;
}

const DIAGNOSTICS_KEY = "diagnostics-mirror";

export async function loadDiagnosticsMirror(db: HablaDatabase): Promise<Array<{ at: number; code: string }>> {
  const row = await db.meta.get(DIAGNOSTICS_KEY);
  return Array.isArray(row?.value) ? (row.value as Array<{ at: number; code: string }>) : [];
}

export async function saveDiagnosticsMirror(db: HablaDatabase, entries: ReadonlyArray<{ at: number; code: string }>): Promise<void> {
  await db.meta.put({ key: DIAGNOSTICS_KEY, value: entries });
}

export async function deleteAllData(db: HablaDatabase): Promise<void> {
  await db.transaction("rw", [db.profiles, db.entries, db.sentences, db.cards, db.reviewLogs, db.caches, db.secrets, db.usage, db.meta], async () => {
    await Promise.all([db.profiles.clear(), db.entries.clear(), db.sentences.clear(), db.cards.clear(), db.reviewLogs.clear(), db.caches.clear(), db.secrets.clear(), db.usage.clear(), db.meta.clear()]);
  });
}
