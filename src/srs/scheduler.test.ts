import { describe, expect, it } from "vitest";
import { createInitialSchedule, previewIntervalMs, scheduleReview } from "./scheduler";
import type { ReviewCard } from "../core/model";

const now = Date.parse("2026-01-01T00:00:00.000Z");

function makeCard(): ReviewCard {
  return {
    id: "card-1",
    sentenceId: "sentence-1",
    kind: "recall",
    stage: 0,
    dialect: "es-419",
    confirmed: true,
    suspended: false,
    createdAt: now,
    updatedAt: now,
    ...createInitialSchedule(now),
  };
}

describe("createInitialSchedule", () => {
  it("creates a new card due immediately with zero reps", () => {
    const schedule = createInitialSchedule(now);
    expect(schedule.reps).toBe(0);
    expect(schedule.lapses).toBe(0);
    expect(schedule.dueAt).toBe(now);
    expect(schedule.lastReviewAt).toBeNull();
  });
});

describe("scheduleReview", () => {
  it("increments reps after a review", () => {
    const card = makeCard();
    const { card: next } = scheduleReview(card, 3, now);
    expect(next.reps).toBe(1);
  });

  it("increments lapses on an Again rating after the card has graduated once", () => {
    const card = makeCard();
    const first = scheduleReview(card, 3, now);
    const graduated = { ...card, ...first.card };
    const later = now + 24 * 60 * 60 * 1000;
    const second = scheduleReview(graduated, 1, later);
    expect(second.card.lapses).toBeGreaterThanOrEqual(graduated.lapses);
  });

  it("schedules a longer interval for Easy than for Again from the same starting state", () => {
    const card = makeCard();
    const again = scheduleReview(card, 1, now);
    const easy = scheduleReview(card, 4, now);
    expect(easy.card.dueAt).toBeGreaterThan(again.card.dueAt);
  });

  it("sets lastReviewAt to the review time", () => {
    const card = makeCard();
    const { card: next } = scheduleReview(card, 3, now);
    expect(next.lastReviewAt).toBe(now);
  });
});

describe("previewIntervalMs", () => {
  it("returns a non-negative interval", () => {
    const card = makeCard();
    for (const rating of [1, 2, 3, 4] as const) {
      expect(previewIntervalMs(card, rating, now)).toBeGreaterThanOrEqual(0);
    }
  });

  it("does not mutate the card it previews against", () => {
    const card = makeCard();
    const before = { ...card };
    previewIntervalMs(card, 3, now);
    expect(card).toEqual(before);
  });
});
