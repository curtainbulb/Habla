import type { SyncAdapter, SyncCredentials } from "../types";
import { createGitSyncAdapter } from "./git";
import { createSupabaseSyncAdapter } from "./supabase";

export { createGitSyncAdapter } from "./git";
export { createSupabaseSyncAdapter } from "./supabase";

export function createAdapterFromCredentials(credentials: SyncCredentials): SyncAdapter {
  switch (credentials.adapter) {
    case "supabase":
      return createSupabaseSyncAdapter(credentials);
    case "git":
      return createGitSyncAdapter(credentials);
  }
}
