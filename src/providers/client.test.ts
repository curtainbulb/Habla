import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderConfig } from "./client";

const { complete } = await import("./client");

function sseResponse(events: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const event of events) controller.enqueue(encoder.encode(`data: ${event}\n\n`));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function anthropicEvents(text: string): string[] {
  return [
    JSON.stringify({ type: "content_block_delta", delta: { text } }),
    JSON.stringify({ type: "message_stop" }),
  ];
}

const ANTHROPIC_CONFIG: ProviderConfig = { provider: "anthropic", providerBaseUrl: "", providerModel: "claude-sonnet-5-5" };

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(sseResponse(anthropicEvents("hola")));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("complete (anthropic provider)", () => {
  it("does not send temperature, top_p, or top_k", async () => {
    await complete({
      system: "system prompt",
      user: "user prompt",
      maxTokens: 100,
      apiKey: "test-key",
      config: ANTHROPIC_CONFIG,
      signal: new AbortController().signal,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(sentBody).not.toHaveProperty("temperature");
    expect(sentBody).not.toHaveProperty("top_p");
    expect(sentBody).not.toHaveProperty("top_k");
  });

  it("sends the pinned anthropic-version header", async () => {
    await complete({
      system: "system prompt",
      user: "user prompt",
      maxTokens: 100,
      apiKey: "test-key",
      config: ANTHROPIC_CONFIG,
      signal: new AbortController().signal,
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get("anthropic-version")).toBe("2026-10-21");
  });
});
