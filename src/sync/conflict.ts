// Shared conflict-resolution core (handover-5, "New feature: progress sync").
// backup.ts's import path treats any id collision with a different value as a
// hard stop ("nothing changed, re-export first") — correct for a one-shot
// manual import, wrong for a sync that runs automatically and needs to make
// progress. This module provides the one piece both paths actually share:
// a canonical, key-order-independent equality check for "did this record
// really change", plus a last-write-wins merge for sync that uses it. Each
// sync adapter calls `mergeRecords` from here rather than writing its own
// equality/merge logic, so this is the single place that decides what a
// conflict is and how it's resolved.

/** Deterministic JSON serialization: object keys sorted, so two records that
 * differ only in key order (e.g. one came from JSON.parse, the other from a
 * fresh object literal) compare equal. Exported for backup.ts to reuse
 * instead of keeping its own copy. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const fields = Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${fields.join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

export type Identified = { id: string };
export type WithUpdatedAt = Identified & { updatedAt: number };

export type MergeResult<T extends Identified> = {
  /** Every record that should exist after the merge, one per id. */
  merged: T[];
  /** ids where local and remote both had the record, it differed, and the
   * merge could only pick a side (no updatedAt to compare, or an exact tie) —
   * surfaced so the UI can tell the user sync made a judgment call. */
  unresolved: string[];
};

/**
 * Last-write-wins merge for a table keyed by id. A record present on only one
 * side is kept as-is (nothing to resolve). A record present on both sides
 * that's byte-for-byte identical (via canonicalJson) is kept as-is. A record
 * present on both sides that differs is resolved by `updatedAt` when both
 * sides have one; ties or missing timestamps keep the local copy and are
 * reported in `unresolved` rather than silently picked.
 */
export function mergeRecords<T extends Identified>(local: T[], remote: T[], getUpdatedAt: (record: T) => number | undefined): MergeResult<T> {
  const localById = new Map(local.map((record) => [record.id, record]));
  const remoteById = new Map(remote.map((record) => [record.id, record]));
  const merged: T[] = [];
  const unresolved: string[] = [];

  for (const id of new Set([...localById.keys(), ...remoteById.keys()])) {
    const localRecord = localById.get(id);
    const remoteRecord = remoteById.get(id);
    if (localRecord && !remoteRecord) {
      merged.push(localRecord);
      continue;
    }
    if (remoteRecord && !localRecord) {
      merged.push(remoteRecord);
      continue;
    }
    // Both present (localRecord/remoteRecord are non-null here).
    const l = localRecord as T;
    const r = remoteRecord as T;
    if (canonicalJson(l) === canonicalJson(r)) {
      merged.push(l);
      continue;
    }
    const localUpdatedAt = getUpdatedAt(l);
    const remoteUpdatedAt = getUpdatedAt(r);
    if (localUpdatedAt !== undefined && remoteUpdatedAt !== undefined && localUpdatedAt !== remoteUpdatedAt) {
      merged.push(localUpdatedAt > remoteUpdatedAt ? l : r);
    } else {
      merged.push(l);
      unresolved.push(id);
    }
  }
  return { merged, unresolved };
}

/** Append-only tables (reviewLogs: a log entry never changes once written)
 * have no `updatedAt` to arbitrate with — any same-id mismatch there is
 * corruption, not a legitimate edit race, so it's always unresolved. */
export function mergeAppendOnly<T extends Identified>(local: T[], remote: T[]): MergeResult<T> {
  return mergeRecords(local, remote, () => undefined);
}
