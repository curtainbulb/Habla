import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseSyncAdapter } from "./supabase";
import type { Backup } from "../../store/backup";

const CONFIG = { projectUrl: "https://x.supabase.co/rest/v1", apiKey: "test-key", table: "sync", rowId: "default" };

const SNAPSHOT: Backup = { format: "habla-backup", version: 1, exportedAt: 1700000000000, entries: [], sentences: [], cards: [], reviewLogs: [] };

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createSupabaseSyncAdapter", () => {
  it("returns null on pull when PostgREST reports no row (406)", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 406 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    expect(await adapter.pull()).toBeNull();
  });

  it("parses a stored row on pull", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ payload: SNAPSHOT }), { status: 200 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    expect(await adapter.pull()).toEqual(SNAPSHOT);
  });

  it("throws on an unexpected row shape", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ payload: { not: "a backup" } }), { status: 200 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    await expect(adapter.pull()).rejects.toThrow();
  });

  it("throws a mapped error on 401", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    await expect(adapter.pull()).rejects.toMatchObject({ code: "LLM_AUTH" });
  });

  it("upserts via POST with merge-duplicates on push", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    await adapter.push(SNAPSHOT);
    expect(fetchMock).toHaveBeenCalledWith(
      `${CONFIG.projectUrl}/${CONFIG.table}`,
      expect.objectContaining({ method: "POST" }),
    );
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get("Prefer")).toBe("resolution=merge-duplicates,return=minimal");
    expect(JSON.parse(init.body as string)).toMatchObject({ id: CONFIG.rowId, payload: SNAPSHOT });
  });

  it("throws on a failed push", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    const adapter = createSupabaseSyncAdapter(CONFIG);
    await expect(adapter.push(SNAPSHOT)).rejects.toMatchObject({ code: "LLM_SERVER" });
  });
});
