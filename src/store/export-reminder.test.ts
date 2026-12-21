import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHablaDatabase, type HablaDatabase } from "./database";
import { EXPORT_REMINDER_INTERVAL_MS, recordExport, shouldRemindExport } from "./repository";
import type { Entry } from "../core/model";

let db: HablaDatabase;

function makeEntry(id: string, createdAt: number): Entry {
  return { id, source: "Tengo un gato.", createdAt, updatedAt: createdAt, status: "complete", doNotSend: false, stage: 0, dialect: "es-419" };
}

beforeEach(async () => {
  db = createHablaDatabase();
  await db.open();
});

afterEach(async () => {
  db.close();
  indexedDB.deleteDatabase("habla-local");
});

describe("shouldRemindExport", () => {
  it("does not remind when there are no entries yet", async () => {
    expect(await shouldRemindExport(db)).toBe(false);
  });

  it("does not remind when the oldest entry is recent and no export has happened", async () => {
    const now = Date.now();
    await db.entries.put(makeEntry("11111111-1111-4111-8111-111111111111", now - 1000));
    expect(await shouldRemindExport(db, now)).toBe(false);
  });

  it("reminds when 7+ days have passed since the oldest entry and no export has ever happened", async () => {
    const now = Date.now();
    await db.entries.put(makeEntry("11111111-1111-4111-8111-111111111111", now - EXPORT_REMINDER_INTERVAL_MS - 1000));
    expect(await shouldRemindExport(db, now)).toBe(true);
  });

  it("does not remind right after an export, even with old entries", async () => {
    const now = Date.now();
    await db.entries.put(makeEntry("11111111-1111-4111-8111-111111111111", now - EXPORT_REMINDER_INTERVAL_MS - 1000));
    await recordExport(db);
    expect(await shouldRemindExport(db, now)).toBe(false);
  });

  it("reminds again once 7+ days have passed since the last export", async () => {
    const now = Date.now();
    await db.entries.put(makeEntry("11111111-1111-4111-8111-111111111111", now - 2 * EXPORT_REMINDER_INTERVAL_MS));
    await recordExport(db);
    const later = now + EXPORT_REMINDER_INTERVAL_MS + 1000;
    expect(await shouldRemindExport(db, later)).toBe(true);
  });
});
