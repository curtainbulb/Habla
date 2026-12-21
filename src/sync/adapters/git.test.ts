import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitSyncAdapter } from "./git";
import type { Backup } from "../../store/backup";

const CONFIG = { repo: "jane/habla-sync", path: "habla-backup.json", token: "ghp_test" };

const SNAPSHOT: Backup = { format: "habla-backup", version: 1, exportedAt: 1700000000000, entries: [], sentences: [], cards: [], reviewLogs: [] };

function toBase64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createGitSyncAdapter", () => {
  it("returns null on pull when the file doesn't exist yet (404)", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    const adapter = createGitSyncAdapter(CONFIG);
    expect(await adapter.pull()).toBeNull();
  });

  it("decodes and parses the base64 file content on pull", async () => {
    const body = JSON.stringify({ content: toBase64(JSON.stringify(SNAPSHOT)), sha: "abc123" });
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
    const adapter = createGitSyncAdapter(CONFIG);
    expect(await adapter.pull()).toEqual(SNAPSHOT);
  });

  it("throws on content that isn't valid JSON", async () => {
    const body = JSON.stringify({ content: toBase64("not json"), sha: "abc123" });
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
    const adapter = createGitSyncAdapter(CONFIG);
    await expect(adapter.pull()).rejects.toThrow();
  });

  it("maps a 409 on push to a retryable conflict error", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 409 }));
    const adapter = createGitSyncAdapter(CONFIG);
    await expect(adapter.push(SNAPSHOT)).rejects.toMatchObject({ code: "IMPORT_CONFLICT", retryable: true });
  });

  it("sends the sha read during pull along with the push, for optimistic concurrency", async () => {
    const pullBody = JSON.stringify({ content: toBase64(JSON.stringify(SNAPSHOT)), sha: "sha-from-pull" });
    fetchMock.mockResolvedValueOnce(new Response(pullBody, { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ content: { sha: "sha-after-push" } }), { status: 200 }));

    const adapter = createGitSyncAdapter(CONFIG);
    await adapter.pull();
    await adapter.push(SNAPSHOT);

    const [, pushInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(JSON.parse(pushInit.body as string)).toMatchObject({ sha: "sha-from-pull" });
  });

  it("omits sha on the first push when nothing was pulled (new file)", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ content: { sha: "new-sha" } }), { status: 200 }));
    const adapter = createGitSyncAdapter(CONFIG);
    await adapter.push(SNAPSHOT);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).sha).toBeUndefined();
  });
});
