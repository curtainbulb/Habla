import { AppError, mapProviderError, recordDiagnostic } from "../core/errors";
import { splitSentences } from "../core/language";
import type { Entry, Profile, Sentence } from "../core/model";
import { addFailedSentence, addSentence, finishEntry, listSentences, setEntryStatus } from "../store/repository";
import type { HablaDatabase } from "../store/database";
import { translateSentence } from "./translator";

export type EntryProgress = { completed: number; total: number; sentence?: Sentence; error?: AppError };

export async function runEntryTranslation(
  db: HablaDatabase,
  entry: Entry,
  profile: Profile,
  apiKey: string,
  signal: AbortSignal,
  onProgress?: (progress: EntryProgress) => void,
): Promise<Entry> {
  if (entry.doNotSend) throw new AppError("LLM_CONFIG", "This entry is marked to stay on this device.");
  const sources = splitSentences(entry.source);
  if (sources.length === 0) throw new AppError("LLM_CONFIG", "Write at least one sentence first.");
  if (sources.length > 20) throw new AppError("LLM_CONFIG", "Break this entry into 20 sentences or fewer to control request size.");
  const entryProfile = { ...profile, stage: entry.stage, dialect: entry.dialect };
  await setEntryStatus(db, entry.id, "translating");
  const existing = await listSentences(db, entry.id);
  const savedByIndex = new Map(existing.map((sentence) => [sentence.idx, sentence]));
  let completed = 0;
  for (let index = 0; index < sources.length; index += 1) {
    if (signal.aborted) break;
    const source = sources[index]!;
    const previous = savedByIndex.get(index);
    if (previous && !previous.errorCode) {
      completed += 1;
      onProgress?.({ completed, total: sources.length, sentence: previous });
      continue;
    }
    if (previous) await db.sentences.delete(previous.id);
    try {
      const translated = await translateSentence(db, source, entryProfile, apiKey, signal);
      const sentence = await addSentence(db, entry, source, { ...translated.result, idx: index }, translated.model, translated.validation);
      completed += 1;
      onProgress?.({ completed, total: sources.length, sentence });
    } catch (error) {
      if (signal.aborted) break;
      const appError = mapProviderError(error);
      recordDiagnostic(appError.code);
      const sentence = await addFailedSentence(db, entry, source, appError.code, index);
      completed += 1;
      onProgress?.({ completed, total: sources.length, sentence, error: appError });
    }
  }
  const updated = await finishEntry(db, entry.id);
  if (!updated) throw new AppError("UNKNOWN", "Entry could not be saved.");
  return updated;
}
