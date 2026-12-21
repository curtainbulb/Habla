export type AppErrorCode =
  | "LLM_KEY_MISSING"
  | "LLM_CONFIG"
  | "LLM_AUTH"
  | "LLM_RATE"
  | "LLM_SERVER"
  | "LLM_TIMEOUT"
  | "LLM_CORS"
  | "LLM_BAD_JSON"
  | "LLM_REFUSAL"
  | "LLM_OVER_BUDGET"
  | "OFFLINE"
  | "STORE_QUOTA"
  | "STORE_BLOCKED"
  | "STORE_MIGRATION"
  | "IMPORT_INVALID"
  | "IMPORT_CONFLICT"
  | "UNKNOWN";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;

  constructor(code: AppErrorCode, message: string, options?: ErrorOptions & { retryable?: boolean }) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
    this.retryable = options?.retryable ?? false;
  }
}

const DIAGNOSTICS_LIMIT = 200;
let diagnostics: Array<{ at: number; code: AppErrorCode }> = [];
let diagnosticsSink: ((entries: ReadonlyArray<{ at: number; code: AppErrorCode }>) => void) | null = null;

/** Registers a sink (called by App.tsx on startup) that mirrors the ring buffer
 * into IndexedDB's meta table, so diagnostics survive a reload — the "small
 * IndexedDB mirror" in section 31. Diagnostics never contain journal text,
 * sentences, or keys; only error codes and timestamps. */
export function setDiagnosticsSink(sink: ((entries: ReadonlyArray<{ at: number; code: AppErrorCode }>) => void) | null): void {
  diagnosticsSink = sink;
}

export function recordDiagnostic(error: AppErrorCode): void {
  diagnostics.push({ at: Date.now(), code: error });
  if (diagnostics.length > DIAGNOSTICS_LIMIT) diagnostics.shift();
  diagnosticsSink?.(diagnostics);
}

export function readDiagnostics(): ReadonlyArray<{ at: number; code: AppErrorCode }> {
  return diagnostics;
}

export function restoreDiagnostics(entries: ReadonlyArray<{ at: number; code: AppErrorCode }>): void {
  diagnostics = entries.slice(-DIAGNOSTICS_LIMIT);
}

export function mapProviderError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new AppError("UNKNOWN", "Request cancelled.");
  }
  if (!navigator.onLine) return new AppError("OFFLINE", "Offline. Your draft is saved.", { retryable: true });
  if (error instanceof TypeError) {
    return new AppError("LLM_CORS", "The provider could not be reached. Check its URL, CORS settings, and network.");
  }
  return new AppError("UNKNOWN", "The request failed. Your English entry is still saved.", { cause: error });
}
