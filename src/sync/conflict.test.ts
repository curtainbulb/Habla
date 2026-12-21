import { describe, expect, it } from "vitest";
import { canonicalJson, mergeAppendOnly, mergeRecords } from "./conflict";

describe("canonicalJson", () => {
  it("is independent of key order", () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it("distinguishes different values", () => {
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });
});

type Row = { id: string; updatedAt: number; value: string };

function row(id: string, updatedAt: number, value: string): Row {
  return { id, updatedAt, value };
}

describe("mergeRecords", () => {
  it("keeps a record present on only one side", () => {
    const { merged, unresolved } = mergeRecords([row("a", 1, "local-only")], [], (r) => r.updatedAt);
    expect(merged).toEqual([row("a", 1, "local-only")]);
    expect(unresolved).toEqual([]);
  });

  it("keeps the identical record without flagging it as a conflict", () => {
    const local = [row("a", 1, "same")];
    const remote = [row("a", 1, "same")];
    const { merged, unresolved } = mergeRecords(local, remote, (r) => r.updatedAt);
    expect(merged).toEqual([row("a", 1, "same")]);
    expect(unresolved).toEqual([]);
  });

  it("picks the record with the later updatedAt when they differ", () => {
    const local = [row("a", 1, "older")];
    const remote = [row("a", 2, "newer")];
    const { merged, unresolved } = mergeRecords(local, remote, (r) => r.updatedAt);
    expect(merged).toEqual([row("a", 2, "newer")]);
    expect(unresolved).toEqual([]);
  });

  it("picks the remote record when it is newer, not just because it differs", () => {
    const local = [row("a", 5, "newer-local")];
    const remote = [row("a", 1, "older-remote")];
    const { merged } = mergeRecords(local, remote, (r) => r.updatedAt);
    expect(merged).toEqual([row("a", 5, "newer-local")]);
  });

  it("reports an unresolved conflict on a tie and keeps local", () => {
    const local = [row("a", 1, "local")];
    const remote = [row("a", 1, "remote")];
    const { merged, unresolved } = mergeRecords(local, remote, (r) => r.updatedAt);
    expect(merged).toEqual([row("a", 1, "local")]);
    expect(unresolved).toEqual(["a"]);
  });

  it("reports an unresolved conflict when updatedAt is unavailable on either side", () => {
    const local = [row("a", 1, "local")];
    const remote = [row("a", 1, "remote")];
    const { unresolved } = mergeRecords(local, remote, () => undefined);
    expect(unresolved).toEqual(["a"]);
  });

  it("merges a mix of local-only, remote-only, identical, and conflicting ids", () => {
    const local = [row("local-only", 1, "x"), row("same", 1, "x"), row("conflict", 2, "local-win")];
    const remote = [row("remote-only", 1, "y"), row("same", 1, "x"), row("conflict", 1, "remote-lose")];
    const { merged, unresolved } = mergeRecords(local, remote, (r) => r.updatedAt);
    expect(merged.map((r) => r.id).sort()).toEqual(["conflict", "local-only", "remote-only", "same"]);
    expect(merged.find((r) => r.id === "conflict")).toEqual(row("conflict", 2, "local-win"));
    expect(unresolved).toEqual([]);
  });
});

describe("mergeAppendOnly", () => {
  it("behaves like mergeRecords with no updatedAt arbiter: every mismatch is unresolved", () => {
    const local = [{ id: "a", value: "local" }];
    const remote = [{ id: "a", value: "remote" }];
    const { merged, unresolved } = mergeAppendOnly(local, remote);
    expect(merged).toEqual([{ id: "a", value: "local" }]);
    expect(unresolved).toEqual(["a"]);
  });

  it("unions disjoint append-only records without conflict", () => {
    const local = [{ id: "a", value: "1" }];
    const remote = [{ id: "b", value: "2" }];
    const { merged, unresolved } = mergeAppendOnly(local, remote);
    expect(merged.map((r) => r.id).sort()).toEqual(["a", "b"]);
    expect(unresolved).toEqual([]);
  });
});
