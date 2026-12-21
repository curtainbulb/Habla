import { z } from "zod";
import type { Backup } from "../store/backup";

/**
 * A sync backend. Deliberately small: a backend only needs to store and
 * return one JSON blob (the whole local backup, same shape as
 * store/backup.ts's `Backup`) — conflict resolution between what's stored
 * remotely and what's local happens once, centrally, in sync/engine.ts, not
 * per adapter (handover-5: "Reuse backup.ts's conflict/duplicate logic as
 * the shared conflict-resolution core across adapters rather than
 * reimplementing it per provider").
 */
export interface SyncAdapter {
  /** Stable id, used as the discriminant when the user's chosen backend is
   * persisted (see repository.ts's sync-credentials secret). */
  readonly id: string;
  /** Label shown in Settings. */
  readonly label: string;
  /** Fetches the remote snapshot, or null if nothing has been pushed yet. */
  pull(): Promise<Backup | null>;
  /** Overwrites the remote snapshot with `snapshot`. */
  push(snapshot: Backup): Promise<void>;
}

// Stored as the "sync-credentials" secret (repository.ts), one JSON blob so
// which adapter is active and its config travel together. Add a new variant
// here, plus a matching `case` in sync/adapters/index.ts, to add a backend —
// nothing else in the app needs to change.
export const SyncCredentialsSchema = z.discriminatedUnion("adapter", [
  z.object({
    adapter: z.literal("supabase"),
    projectUrl: z.string().url().max(2048),
    apiKey: z.string().min(1).max(4096),
    table: z.string().min(1).max(128),
    rowId: z.string().min(1).max(128),
  }),
  z.object({
    adapter: z.literal("git"),
    repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/, "Use the \"owner/repo\" form."),
    path: z.string().min(1).max(1024),
    branch: z.string().max(256).optional(),
    token: z.string().min(1).max(4096),
  }),
]);
export type SyncCredentials = z.infer<typeof SyncCredentialsSchema>;

export type SyncResult = {
  /** Local record ids where the merge had to pick a side without a reliable
   * `updatedAt` to arbitrate with — the user may want to review these. */
  unresolvedConflicts: string[];
  /** Whether anything was written back to IndexedDB (false the very first
   * time, when there is no remote snapshot yet and this call only pushed). */
  pulledChanges: boolean;
};
