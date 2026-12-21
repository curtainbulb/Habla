import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHablaDatabase, type HablaDatabase } from "../store/database";
import { createDefaultProfile } from "../core/model";

const completeMock = vi.fn();
vi.mock("./client", () => ({ complete: (...args: unknown[]) => completeMock(...args) }));

const { translateSentence } = await import("./translator");

function sentenceJson(spanish: string): string {
  return JSON.stringify({
    sentences: [{
      idx: 0,
      simplified_english: "I have coffee.",
      dropped_note: "",
      spanish,
      gloss: [],
      register_alternatives: [],
      dialect_notes: [],
      vocab: [],
    }],
  });
}

let db: HablaDatabase;

beforeEach(async () => {
  completeMock.mockReset();
  db = createHablaDatabase();
  await db.open();
});

afterEach(async () => {
  db.close();
  indexedDB.deleteDatabase("habla-local");
});

const profile = { ...createDefaultProfile(), stage: 0 as const, provider: "anthropic" as const, providerModel: "test-model" };

describe("translateSentence stage retry", () => {
  it("accepts the first result outright when it has no stage violations", async () => {
    completeMock.mockResolvedValueOnce({ text: sentenceJson("Tengo café."), inputTokens: 10, outputTokens: 5 });
    const { result, validation } = await translateSentence(db, "I have coffee.", profile, "key", new AbortController().signal);
    expect(result.spanish).toBe("Tengo café.");
    expect(validation.stageViolations).toEqual([]);
    expect(completeMock).toHaveBeenCalledTimes(1);
  });

  it("retries once and accepts the retry when it fixes the stage violation", async () => {
    const tooLong = Array.from({ length: 20 }, () => "palabra").join(" ");
    completeMock
      .mockResolvedValueOnce({ text: sentenceJson(tooLong), inputTokens: 10, outputTokens: 5 })
      .mockResolvedValueOnce({ text: sentenceJson("Tengo café."), inputTokens: 10, outputTokens: 5 });
    const { result, validation } = await translateSentence(db, "I have coffee.", profile, "key", new AbortController().signal);
    expect(result.spanish).toBe("Tengo café.");
    expect(validation.stageViolations).toEqual([]);
    expect(completeMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the original result when the retry does not improve on it", async () => {
    const tooLong = Array.from({ length: 20 }, () => "palabra").join(" ");
    const stillTooLong = Array.from({ length: 18 }, () => "otra").join(" ");
    completeMock
      .mockResolvedValueOnce({ text: sentenceJson(tooLong), inputTokens: 10, outputTokens: 5 })
      .mockResolvedValueOnce({ text: sentenceJson(stillTooLong), inputTokens: 10, outputTokens: 5 });
    const { result, validation } = await translateSentence(db, "I have coffee.", profile, "key", new AbortController().signal);
    expect(result.spanish).toBe(tooLong);
    expect(validation.stageViolations.length).toBeGreaterThan(0);
    expect(completeMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the original result when the retry call itself throws", async () => {
    const tooLong = Array.from({ length: 20 }, () => "palabra").join(" ");
    completeMock
      .mockResolvedValueOnce({ text: sentenceJson(tooLong), inputTokens: 10, outputTokens: 5 })
      .mockRejectedValueOnce(new Error("network down"));
    const { result } = await translateSentence(db, "I have coffee.", profile, "key", new AbortController().signal);
    expect(result.spanish).toBe(tooLong);
    expect(completeMock).toHaveBeenCalledTimes(2);
  });
});
