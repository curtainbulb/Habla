import { z } from "zod";
import { AppError } from "../core/errors";
import type { Profile } from "../core/model";

export type ProviderConfig = Pick<Profile, "provider" | "providerBaseUrl" | "providerModel">;
export type CompletionRequest = { system: string; user: string; maxTokens: number; apiKey: string; config: ProviderConfig; signal: AbortSignal };
export type CompletionResponse = { text: string; inputTokens: number | null; outputTokens: number | null };

const JsonRecordSchema = z.record(z.string(), z.unknown());
const ModelListSchema = z.object({ data: z.array(z.object({ id: z.string() })).optional(), models: z.array(z.object({ name: z.string() })).optional() }).passthrough();

function normalizedBaseUrl(config: ProviderConfig): string {
  if (config.provider === "anthropic") return "https://api.anthropic.com/v1";
  const raw = config.providerBaseUrl.trim();
  if (!raw) throw new AppError("LLM_CONFIG", "Enter the provider URL first.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch (cause) {
    throw new AppError("LLM_CONFIG", "Provider URL is not valid.", { cause });
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new AppError("LLM_CONFIG", "Use an HTTPS provider URL, or HTTP on localhost only. Do not put keys in the URL.");
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (config.provider === "ollama" && !path.endsWith("/v1")) url.pathname = `${path}/v1`;
  if (config.provider === "openai" && !path.endsWith("/v1")) url.pathname = `${path}/v1`;
  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/$/, "");
}

function responseError(status: number, retryAfter: string | null): AppError {
  if (status === 401 || status === 403) return new AppError("LLM_AUTH", "Provider rejected the key. Check it in Settings.");
  if (status === 429) return new AppError("LLM_RATE", `Provider rate limit reached${retryAfter ? `; retry after ${retryAfter} seconds` : ""}.`, { retryable: true });
  if (status >= 500) return new AppError("LLM_SERVER", "Provider is temporarily unavailable.", { retryable: true });
  return new AppError("LLM_CONFIG", `Provider returned HTTP ${status}.`);
}

function readRecord(value: unknown): Record<string, unknown> {
  const parsed = JsonRecordSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

function readText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function listModels(config: ProviderConfig, apiKey: string, signal?: AbortSignal): Promise<string[]> {
  if (config.provider === "none") throw new AppError("LLM_CONFIG", "Choose a provider first.");
  if (config.provider !== "ollama" && !apiKey) throw new AppError("LLM_KEY_MISSING", "Add the provider key in Settings.");
  const baseUrl = normalizedBaseUrl(config);
  const headers = new Headers({ Accept: "application/json" });
  if (config.provider === "anthropic") {
    headers.set("x-api-key", apiKey);
    headers.set("anthropic-version", "2026-10-21");
    headers.set("anthropic-dangerous-direct-browser-access", "true");
  } else if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
  try {
    const response = await fetch(`${baseUrl}/models`, { headers, signal, cache: "no-store" });
    if (!response.ok) throw responseError(response.status, response.headers.get("retry-after"));
    const payload: unknown = await response.json();
    const parsed = ModelListSchema.safeParse(payload);
    if (!parsed.success) throw new AppError("LLM_CONFIG", "Provider model response did not match the expected format.");
    const models = config.provider === "ollama"
      ? parsed.data.models?.map(({ name }) => name) ?? parsed.data.data?.map(({ id }) => id) ?? []
      : parsed.data.data?.map(({ id }) => id) ?? parsed.data.models?.map(({ name }) => name) ?? [];
    return [...new Set(models)].filter((model) => model.length > 0).sort((a, b) => a.localeCompare(b));
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    if (error instanceof TypeError) throw new AppError("LLM_CORS", "Could not reach the provider. Check its URL, CORS settings, and network.", { cause: error });
    throw new AppError("UNKNOWN", "Could not list provider models.", { cause: error });
  }
}

async function streamSse(response: Response, config: ProviderConfig, signal: AbortSignal): Promise<CompletionResponse> {
  if (!response.body) throw new AppError("LLM_SERVER", "Provider returned an empty response.", { retryable: true });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  const acceptEvent = (raw: string): boolean => {
    const data = raw.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
    if (!data || data === "[DONE]") return false;
    let value: unknown;
    try {
      value = JSON.parse(data) as unknown;
    } catch {
      return false;
    }
    const event = readRecord(value);
    if (config.provider === "anthropic") {
      const usage = readRecord(event.usage);
      inputTokens = readNumber(usage.input_tokens) ?? inputTokens;
      const delta = readRecord(event.delta);
      outputTokens = readNumber(delta.output_tokens) ?? outputTokens;
      if (event.type === "content_block_delta") text += readText(delta.text) ?? "";
      if (event.type === "error") throw new AppError("LLM_SERVER", "Provider ended the stream with an error.", { retryable: true });
    } else {
      const usage = readRecord(event.usage);
      inputTokens = readNumber(usage.prompt_tokens) ?? inputTokens;
      outputTokens = readNumber(usage.completion_tokens) ?? outputTokens;
      const choices = Array.isArray(event.choices) ? event.choices : [];
      const first = readRecord(choices[0]);
      const delta = readRecord(first.delta);
      text += readText(delta.content) ?? "";
      const refusal = readText(delta.refusal);
      if (refusal) throw new AppError("LLM_REFUSAL", "Provider declined this request.");
    }
    return false;
  };
  try {
    while (true) {
      if (signal.aborted) throw new DOMException("Request cancelled", "AbortError");
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replaceAll("\r\n", "\n");
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        acceptEvent(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
  if (!text.trim()) throw new AppError("LLM_SERVER", "Provider ended the stream before returning text.", { retryable: true });
  return { text, inputTokens, outputTokens };
}

async function requestOnce(request: CompletionRequest): Promise<CompletionResponse> {
  const { config } = request;
  const baseUrl = normalizedBaseUrl(config);
  const headers = new Headers({ Accept: "text/event-stream", "Content-Type": "application/json", "Cache-Control": "no-store" });
  let url: string;
  let body: Record<string, unknown>;
  if (config.provider === "anthropic") {
    headers.set("x-api-key", request.apiKey);
    headers.set("anthropic-version", "2026-10-21");
    headers.set("anthropic-dangerous-direct-browser-access", "true");
    url = `${baseUrl}/messages`;
    // No temperature/top_p/top_k: API version 2026-10-21 returns a 400 for any
    // of the three, even at a default value, on every model. There is no
    // replacement parameter for the old low-temperature determinism.
    body = {
      model: config.providerModel,
      max_tokens: request.maxTokens,
      stream: true,
      system: request.system,
      messages: [{ role: "user", content: request.user }],
    };
  } else {
    if (request.apiKey) headers.set("Authorization", `Bearer ${request.apiKey}`);
    url = `${baseUrl}/chat/completions`;
    body = {
      model: config.providerModel,
      max_tokens: request.maxTokens,
      temperature: 0.1,
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: "system", content: request.system }, { role: "user", content: request.user }],
    };
  }
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: request.signal, cache: "no-store" });
  if (!response.ok) throw responseError(response.status, response.headers.get("retry-after"));
  return streamSse(response, config, request.signal);
}

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Request cancelled", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Request cancelled", "AbortError"));
    }, { once: true });
  });
}

export async function complete(request: CompletionRequest): Promise<CompletionResponse> {
  if (request.config.provider === "none") throw new AppError("LLM_CONFIG", "Choose a provider in Settings.");
  if (request.config.providerModel.trim().length === 0) throw new AppError("LLM_CONFIG", "Select a model in Settings.");
  if (request.config.provider !== "ollama" && !request.apiKey) throw new AppError("LLM_KEY_MISSING", "Add the provider key in Settings.");
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), 45_000);
  const signal = AbortSignal.any([request.signal, timeoutController.signal]);
  const requestWithTimeout = { ...request, signal };
  let lastError: unknown;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await requestOnce(requestWithTimeout);
      } catch (error) {
        lastError = error;
        if (!(error instanceof AppError) || !error.retryable || attempt === 2) throw error;
        const delay = error.code === "LLM_RATE" ? 2_000 * (attempt + 1) : 500 * (2 ** attempt);
        await wait(delay, signal);
      }
    }
  } catch (error) {
    if (timeoutController.signal.aborted && !request.signal.aborted) throw new AppError("LLM_TIMEOUT", "Provider took longer than 45 seconds.", { retryable: true, cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
  }
  throw lastError;
}
