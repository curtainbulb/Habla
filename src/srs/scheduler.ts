import { createEmptyCard, fsrs, Rating, type Card as FsrsCard } from "ts-fsrs";
import type { ReviewCard } from "../core/model";

export type ScheduleFields = Pick<ReviewCard, "dueAt" | "stability" | "difficulty" | "elapsedDays" | "scheduledDays" | "learningSteps" | "reps" | "lapses" | "state" | "lastReviewAt">;

function toFsrsCard(card: ReviewCard): FsrsCard {
  return {
    due: new Date(card.dueAt),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsedDays,
    scheduled_days: card.scheduledDays,
    learning_steps: card.learningSteps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as FsrsCard["state"],
    last_review: card.lastReviewAt === null ? undefined : new Date(card.lastReviewAt),
  };
}

function fromFsrsCard(card: FsrsCard, nowMs: number): ScheduleFields {
  return {
    dueAt: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReviewAt: card.last_review?.getTime() ?? nowMs,
  };
}

export function createInitialSchedule(nowMs: number): ScheduleFields {
  const card = createEmptyCard(new Date(nowMs));
  return {
    dueAt: nowMs,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReviewAt: null,
  };
}

export function scheduleReview(card: ReviewCard, rating: 1 | 2 | 3 | 4, nowMs: number): { card: ScheduleFields; elapsedDays: number; scheduledDays: number } {
  const scheduler = fsrs({ enable_fuzz: false, learning_steps: [], relearning_steps: [] });
  const grade = rating === 1 ? Rating.Again : rating === 2 ? Rating.Hard : rating === 3 ? Rating.Good : Rating.Easy;
  const result = scheduler.next(toFsrsCard(card), new Date(nowMs), grade);
  const fields = fromFsrsCard(result.card, nowMs);
  return {
    card: fields,
    elapsedDays: result.log.elapsed_days,
    scheduledDays: result.log.scheduled_days,
  };
}

export function previewIntervalMs(card: ReviewCard, rating: 1 | 2 | 3 | 4, nowMs = Date.now()): number {
  return Math.max(0, scheduleReview(card, rating, nowMs).card.dueAt - nowMs);
}
