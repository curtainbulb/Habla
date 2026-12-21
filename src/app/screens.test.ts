import { describe, expect, it } from "vitest";
import { lapsingCardsForProgress } from "./screens";
import type { ReviewCard, Sentence } from "../core/model";

const now = Date.now();

function makeCard(overrides: Partial<ReviewCard> & { id: string; sentenceId: string }): ReviewCard {
  return {
    kind: "cloze",
    stage: 0,
    dialect: "es-419",
    confirmed: true,
    suspended: false,
    createdAt: now,
    updatedAt: now,
    dueAt: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReviewAt: null,
    ...overrides,
  };
}

function makeSentence(id: string, spanish: string): Sentence {
  return {
    id,
    entryId: "entry-1",
    source: "journal",
    idx: 0,
    english: "placeholder",
    simplified_english: "placeholder",
    dropped_note: "",
    spanish,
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

describe("lapsingCardsForProgress", () => {
  it("excludes cards with zero lapses", () => {
    const cards = [makeCard({ id: "c1", sentenceId: "s1", lapses: 0 })];
    const sentences = [makeSentence("s1", "Tengo un gato.")];
    expect(lapsingCardsForProgress(cards, sentences)).toHaveLength(0);
  });

  it("excludes unconfirmed cards even with lapses", () => {
    const cards = [makeCard({ id: "c1", sentenceId: "s1", lapses: 3, confirmed: false })];
    const sentences = [makeSentence("s1", "Tengo un gato.")];
    expect(lapsingCardsForProgress(cards, sentences)).toHaveLength(0);
  });

  it("includes confirmed cards with lapses, joined to their sentence text", () => {
    const cards = [makeCard({ id: "c1", sentenceId: "s1", lapses: 2 })];
    const sentences = [makeSentence("s1", "Tengo un gato.")];
    const result = lapsingCardsForProgress(cards, sentences);
    expect(result).toEqual([{ cardId: "c1", spanish: "Tengo un gato.", lapses: 2 }]);
  });

  it("sorts by lapses descending", () => {
    const cards = [
      makeCard({ id: "c1", sentenceId: "s1", lapses: 1 }),
      makeCard({ id: "c2", sentenceId: "s2", lapses: 5 }),
      makeCard({ id: "c3", sentenceId: "s3", lapses: 3 }),
    ];
    const sentences = [makeSentence("s1", "uno"), makeSentence("s2", "dos"), makeSentence("s3", "tres")];
    expect(lapsingCardsForProgress(cards, sentences).map((entry) => entry.cardId)).toEqual(["c2", "c3", "c1"]);
  });

  it("caps the result at 10 entries", () => {
    const cards = Array.from({ length: 15 }, (_, i) => makeCard({ id: `c${i}`, sentenceId: `s${i}`, lapses: i + 1 }));
    const sentences = Array.from({ length: 15 }, (_, i) => makeSentence(`s${i}`, `sentence ${i}`));
    expect(lapsingCardsForProgress(cards, sentences)).toHaveLength(10);
  });

  it("skips a card whose sentence is missing (data integrity gap, not a crash)", () => {
    const cards = [makeCard({ id: "c1", sentenceId: "missing-sentence", lapses: 2 })];
    expect(lapsingCardsForProgress(cards, [])).toHaveLength(0);
  });
});
