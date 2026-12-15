import { createEmptyCard, fsrs, Rating, type Card, type Grade } from "ts-fsrs";

const scheduler = fsrs();

export type RatingName = "again" | "hard" | "good" | "easy";

const RATING_MAP: Record<RatingName, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export function createInitialFsrsState(now = new Date()): Record<string, unknown> {
  const card = createEmptyCard(now);
  return serializeCard(card);
}

export function reviewFsrsCard(
  stored: Record<string, unknown> | null | undefined,
  rating: RatingName,
  now = new Date(),
): { state: Record<string, unknown>; due: number } {
  const card = deserializeCard(stored, now);
  const next = scheduler.next(card, now, RATING_MAP[rating]).card;
  return {
    state: serializeCard(next),
    due: next.due.getTime(),
  };
}

function serializeCard(c: Card): Record<string, unknown> {
  return {
    ...c,
    due: c.due instanceof Date ? c.due.toISOString() : c.due,
    last_review: c.last_review instanceof Date ? c.last_review.toISOString() : c.last_review,
  };
}

function deserializeCard(raw: Record<string, unknown> | null | undefined, fallbackNow: Date): Card {
  if (!raw || typeof raw !== "object") return createEmptyCard(fallbackNow);
  const base = createEmptyCard(fallbackNow);
  return {
    ...base,
    ...(raw as Partial<Card>),
    due: raw.due ? new Date(String(raw.due)) : fallbackNow,
    last_review: raw.last_review ? new Date(String(raw.last_review)) : undefined,
  };
}
