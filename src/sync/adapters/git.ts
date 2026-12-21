import { AppError } from "../../core/errors";
import { BackupSchema, type Backup } from "../../store/backup";
import type { SyncAdapter } from "../types";

// Zero new infra (handover-5's "Git-as-transport" row): reuses the GitHub
// personal access token the user already needs for the Pages deploy, and
// the GitHub REST "contents" API's own If-Match-by-sha concurrency check
// instead of reimplementing optimistic locking — a PUT with a stale `sha`
// is rejected by GitHub with 409/422, so a real conflict (two devices
// pushed between this adapter's pull and push) fails loudly rather than
// silently losing a write. The review history this buys is free: every
// sync is a commit.

export type GitSyncConfig = {
  /** "owner/repo", e.g. "jane/habla-sync". Must be a repo the token can write to. */
  repo: string;
  /** Path to the snapshot file within the repo, e.g. "habla-backup.json". */
  path: string;
  /** Branch to commit to. Defaults to the repo's default branch if omitted. */
  branch?: string;
  /** A GitHub PAT with `repo` scope (classic) or Contents: Read and write
   * (fine-grained) on just that repository. */
  token: string;
};

type ContentsGetResponse = { content: string; sha: string };

function headers(config: GitSyncConfig, extra?: Record<string, string>): Headers {
  return new Headers({
    Authorization: `Bearer ${config.token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra,
  });
}

function contentsUrl(config: GitSyncConfig): string {
  const query = config.branch ? `?ref=${encodeURIComponent(config.branch)}` : "";
  return `https://api.github.com/repos/${config.repo}/contents/${config.path}${query}`;
}

function responseError(status: number): AppError {
  if (status === 401) return new AppError("LLM_AUTH", "GitHub rejected the token.");
  if (status === 403) return new AppError("LLM_AUTH", "GitHub token lacks write access to this repository.");
  if (status === 404) return new AppError("LLM_CONFIG", "Repository or path not found. Check the repo and path in sync settings.");
  if (status === 409 || status === 422) return new AppError("IMPORT_CONFLICT", "Another device pushed since the last pull. Sync again to pick up its changes first.", { retryable: true });
  if (status >= 500) return new AppError("LLM_SERVER", "GitHub is temporarily unavailable.", { retryable: true });
  return new AppError("LLM_CONFIG", `GitHub returned HTTP ${status}.`);
}

function encodeUtf8Base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

function decodeUtf8Base64(base64: string): string {
  const binary = atob(base64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function createGitSyncAdapter(config: GitSyncConfig): SyncAdapter {
  // Cached between pull() and push() in the same syncNow() call so push can
  // send the sha it just read, rather than re-fetching it (and racing a
  // second time against whatever's changed in between).
  let lastKnownSha: string | undefined;

  return {
    id: "git",
    label: "GitHub repo",
    async pull(): Promise<Backup | null> {
      let response: Response;
      try {
        response = await fetch(contentsUrl(config), { headers: headers(config) });
      } catch (cause) {
        throw new AppError("LLM_CORS", "Could not reach GitHub. Check the network.", { cause });
      }
      if (response.status === 404) {
        lastKnownSha = undefined;
        return null;
      }
      if (!response.ok) throw responseError(response.status);
      const body = (await response.json()) as ContentsGetResponse;
      lastKnownSha = body.sha;
      let parsed: unknown;
      try {
        parsed = JSON.parse(decodeUtf8Base64(body.content));
      } catch (cause) {
        throw new AppError("IMPORT_INVALID", "Sync file in the repo is not valid JSON.", { cause });
      }
      const result = BackupSchema.safeParse(parsed);
      if (!result.success) throw new AppError("IMPORT_INVALID", "Sync file in the repo did not match the expected backup format.");
      return result.data;
    },
    async push(snapshot: Backup): Promise<void> {
      const body: Record<string, unknown> = {
        message: `sync: update ${config.path}`,
        content: encodeUtf8Base64(`${JSON.stringify(snapshot, null, 2)}\n`),
      };
      if (config.branch) body.branch = config.branch;
      if (lastKnownSha) body.sha = lastKnownSha;
      let response: Response;
      try {
        response = await fetch(contentsUrl(config), { method: "PUT", headers: headers(config), body: JSON.stringify(body) });
      } catch (cause) {
        throw new AppError("LLM_CORS", "Could not reach GitHub. Check the network.", { cause });
      }
      if (!response.ok) throw responseError(response.status);
      const result = (await response.json()) as { content: { sha: string } };
      lastKnownSha = result.content.sha;
    },
  };
}
