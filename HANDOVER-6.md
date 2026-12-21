# Handover — Habla v2, session 6

Read HANDOVER-5.md first; it's short and everything in it is still true
except the three items it ordered, which are now done (see below). Don't
re-verify facts already confirmed in HANDOVER-5 or re-state its caveats —
that file's last section has the process reminders if you need them.

## Before you touch anything: plan, don't just start typing

The previous session (5->6) under-planned the sync feature: it designed the
adapter interface and wrote two backends before checking what UI, if any,
was in scope, and before deciding how big "done" was allowed to be. That's
why this handover exists mid-feature instead of the feature being finished.
Don't repeat that. Concretely, before writing code this session:

1. Read every file listed under "What's already built" below, in full,
   before writing anything that touches them. Don't guess their shape from
   filenames.
2. Write down (even just in your own scratch notes) what "done" means for
   the Settings UI task specifically — what screens/states change, what a
   user can click, what happens on error — before opening an editor. If you
   can't state it in 3-4 bullets, you don't understand the task yet.
3. Check `npm run check` passes *before* you change anything, so you know
   your starting point is clean. It should be (see below).
4. Prefer the smallest change that makes the feature usable end-to-end over
   a bigger change that covers more cases. A sync panel that only supports
   one adapter but actually works beats one that half-supports two.

## Verified this session start (cold install)

`npm run check` passes: tokens, data (166 verbs, 0 errors), source lint,
typecheck, 119/119 unit tests, production build. That's a higher verb count
and test count than HANDOVER-5 reported — session 5->6 extended the verb
rule classes and added the sync module since then; see below.

## Done since HANDOVER-5 (all three ordered items)

**1. Verb coverage.** `tools/build-forms.mjs`'s four rule classes went from
71 to 166 verbs (96 regular, 42 stem-changing, 11 y-insertion, 17
irregular). Still no target number — same open-ended "extend until you run
out of verbs a rule covers" instruction as before applies if you want to
keep going. Every addition was checked against standard conjugation by
hand; a handful of trickier generated forms (negué, consigo, murió, huyo)
were additionally spot-checked programmatically. `tools/build-forms.test.ts`
no longer hardcodes a total-verb-count magic number — it asserts the
structural invariant (18 forms per verb) instead, so adding more verbs
won't require editing the test.

**2. GitHub Pages deploy.** `.github/workflows/deploy.yml` exists, using
`actions/deploy-pages`. `vite.config.ts`'s `base: "./"` already works for
Pages; nothing there needed to change. Two caveat:
- No `.git` repository exists in this sandbox (confirmed, not assumed) — if
  that's still true for you, `git init`, add a remote, and push before this
  workflow can run anywhere.
- Three of the five actions in that file are SHA-pinned like `ci.yml`
  already does for `checkout`/`setup-node`; the other two
  (`configure-pages`, `deploy-pages`) are pinned by version tag only,
  because web search only ever surfaced their commit's 7-character
  abbreviation, not the full 40-char SHA, and inventing the rest would be a
  real correctness bug (a wrong SHA pin fails the workflow outright). If you
  have a way to resolve the full SHA (e.g. an authenticated GitHub API call
  that isn't rate-limited), pin those too and delete the comments
  explaining why they weren't. Don't just copy a SHA that merely looks
  plausible.

**3. Sync adapter interface + two adapters (service layer only — see "Not
done" below).** New `src/sync/` module:

- `types.ts` — `SyncAdapter` interface (`pull(): Promise<Backup | null>`,
  `push(snapshot: Backup): Promise<void>`), and `SyncCredentialsSchema`, a
  zod discriminated union keyed by `adapter` ("supabase" | "git"). Add a
  new adapter by adding a union member here and a `case` in
  `adapters/index.ts` — nothing else needs to change.
- `conflict.ts` — `canonicalJson` (key-order-independent equality) and
  `mergeRecords`/`mergeAppendOnly` (last-write-wins by `updatedAt`, or
  "unresolved" if there's a tie or no timestamp to compare). `store/
  backup.ts` now imports `canonicalJson` from here instead of keeping its
  own copy — this is the "shared conflict-resolution core" HANDOVER-5
  asked for; don't let a new adapter grow its own copy of this logic.
- `engine.ts` — `syncNow(db, adapter)`: pulls the remote snapshot, merges it
  against `createBackup(db)` table-by-table via `conflict.ts`, writes the
  merge back to IndexedDB, then pushes the merged snapshot so the remote
  side catches up too. First call against an adapter with nothing stored
  yet just pushes and returns `{ pulledChanges: false }`.
- `adapters/supabase.ts` — plain `fetch` against PostgREST (no
  `@supabase/supabase-js` dependency; a single JSON blob in one row doesn't
  need the SDK's query builder or realtime surface). Expects a table with
  columns `id text primary key, payload jsonb, updated_at timestamptz`.
- `adapters/git.ts` — commits the snapshot to a file in a GitHub repo via
  the Contents API, using GitHub's own `sha`-based optimistic concurrency
  (a push with a stale `sha` is rejected with 409/422, surfaced as a
  retryable `IMPORT_CONFLICT`) instead of reimplementing locking.
- `adapters/index.ts` — `createAdapterFromCredentials(credentials)`, the
  one place that switches on which adapter to construct.
- `store/repository.ts` — `loadSyncCredentials` / `saveSyncCredentials` /
  `clearSyncCredentials`, storing the credentials blob as a new
  `"sync-credentials"` row in the existing `secrets` table (`SecretSchema`'s
  `id` is now `"provider-key" | "sync-credentials"`, not just the former).
  Already included in the app's existing "clear everything" transaction.
- Tests: `conflict.test.ts`, `engine.test.ts`, `adapters/supabase.test.ts`,
  `adapters/git.test.ts`, plus credential round-trip tests added to
  `repository.test.ts`. 37 tests total for this module, all passing.

## Not done — this is the actual next task

**No Settings UI for sync exists yet.** The service layer above is
complete and tested, but nothing in the app calls it. `createBackup`,
`syncNow`, and `createAdapterFromCredentials` are all unused outside their
own tests right now. Before writing UI code:

- Read `src/app/SettingsScreen.tsx` in full. It already has a working
  pattern for a similar problem — the provider-key field (around where it
  reads `keyPresent`/`keyInputRef`) — that stores a secret, shows whether
  one is already saved without revealing it, and lets the user replace it.
  The sync-credentials UI should follow that same pattern, not invent a new
  one, and it has two variants to support (Supabase's four fields, Git's
  three-to-four), not one.
- Decide, and write down before coding, what "sync now" actually does in
  the UI: is it a button the user presses, or does it run automatically on
  some interval/event? HANDOVER-5's original feature request doesn't say,
  and guessing wrong here is exactly the kind of under-planning this
  handover opened by warning about. If it's ambiguous, that's a
  `ask_user_input`-shaped question, not a coin flip.
  - If "sync on an interval" is chosen: this is a documents-and-SW PWA with
    `tools/vite-pwa.ts` and `dist/sw.js` already in the build — check
    whether a background sync pattern fits what's already there before
    adding a new one from scratch.
- Surface `SyncResult.unresolvedConflicts` somewhere a user would actually
  see it. Silently keeping local and moving on (which `syncNow` does) is a
  deliberate design choice already made for you (see `conflict.ts`'s
  comments) — the UI's job is just to tell the user it happened, not to
  build a merge-resolution interface from scratch.
- `npm run check` after every step, same as HANDOVER-5 said — it's still
  the only gate that exists. Don't add a new one unless asked.

## One existing decision worth re-checking, not re-litigating

The merge-all-tables-as-one-blob design (whole `Backup` object pushed and
pulled, not per-record deltas) was chosen because `backup.ts` already
treats the DB that way and HANDOVER-5 asked to reuse it, not because it's
necessarily the best long-term shape — it means every sync call moves the
whole DB (fine for this project's scale: a single user's `entries`/
`sentences`/`cards`/`reviewLogs`, not a multi-user dataset). If at some
point that stops being fine, that's a reason to revisit it with a real
comparison of alternatives, not a reason to silently rewrite it as a side
effect of the Settings UI task.
