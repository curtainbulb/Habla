import { z } from "zod";
import { AppError } from "../../core/errors";
import { BackupSchema, type Backup } from "../../store/backup";
import type { SyncAdapter } from "../types";

// No @supabase/supabase-js dependency: PostgREST (what Supabase's free tier
// exposes over the "Postgres + Auth" row in the handover's table) is a plain
// REST API, and a single-user sync blob needs none of the SDK's realtime or
// query-builder surface — one row, two verbs (GET/PUT by id), via fetch,
// matching the rest of this codebase's provider client in
// src/providers/client.ts. Lighter than the SDK, not just "the lightest SDK".

export type SupabaseSyncConfig = {
  /** Project REST URL, e.g. "https://xyzcompany.supabase.co/rest/v1". */
  projectUrl: string;
  /** The project's anon or service key, sent as both apikey and Bearer. */
  apiKey: string;
  /** Table name holding the sync blob (see docs/architecture.md for the
   * one-time `create table` this expects: id text primary key, payload
   * jsonb, updated_at timestamptz). */
  table: string;
  /** Row id for this device's single user (anything stable; "default" is
   * fine for a single-user deployment). */
  rowId: string;
};

const RowSchema = z.object({ payload: BackupSchema });

function headers(config: SupabaseSyncConfig, extra?: Record<string, string>): Headers {
  return new Headers({
    apikey: config.apiKey,
    Authorization: `Bearer ${config.apiKey}`,
    "Content-Type": "application/json",
    ...extra,
  });
}

function responseError(status: number): AppError {
  if (status === 401 || status === 403) return new AppError("LLM_AUTH", "Supabase rejected the API key.");
  if (status === 404) return new AppError("LLM_CONFIG", "Supabase table not found. Check the table name in sync settings.");
  if (status >= 500) return new AppError("LLM_SERVER", "Supabase is temporarily unavailable.", { retryable: true });
  return new AppError("LLM_CONFIG", `Supabase returned HTTP ${status}.`);
}

export function createSupabaseSyncAdapter(config: SupabaseSyncConfig): SyncAdapter {
  const base = config.projectUrl.replace(/\/+$/, "");
  const url = `${base}/${config.table}?id=eq.${encodeURIComponent(config.rowId)}&select=payload`;

  return {
    id: "supabase",
    label: "Supabase",
    async pull(): Promise<Backup | null> {
      let response: Response;
      try {
        response = await fetch(url, { headers: headers(config, { Accept: "application/vnd.pgrst.object+json" }), cache: "no-store" });
      } catch (cause) {
        throw new AppError("LLM_CORS", "Could not reach Supabase. Check the project URL and network.", { cause });
      }
      if (response.status === 406) return null; // PGRST116: no row yet.
      if (!response.ok) throw responseError(response.status);
      const payload: unknown = await response.json();
      const parsed = RowSchema.safeParse(payload);
      if (!parsed.success) throw new AppError("IMPORT_INVALID", "Supabase sync row did not match the expected backup format.");
      return parsed.data.payload;
    },
    async push(snapshot: Backup): Promise<void> {
      let response: Response;
      try {
        response = await fetch(`${base}/${config.table}`, {
          method: "POST",
          headers: headers(config, { Prefer: "resolution=merge-duplicates,return=minimal" }),
          body: JSON.stringify({ id: config.rowId, payload: snapshot, updated_at: new Date(snapshot.exportedAt).toISOString() }),
        });
      } catch (cause) {
        throw new AppError("LLM_CORS", "Could not reach Supabase. Check the project URL and network.", { cause });
      }
      if (!response.ok) throw responseError(response.status);
    },
  };
}
