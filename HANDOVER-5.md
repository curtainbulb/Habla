# Handover — Habla v2, session 5

Prior handovers (HANDOVER.md through HANDOVER-4.md) are historical context,
not a style to imitate. They re-stated the same process reminders
("diff byte-for-byte," "run a negative control") in nearly every section.
Don't do that here — state a fact once. If you need the process reminders,
they're in HANDOVER-4's last section; this file won't repeat them.

## Verified this session (cold install, not copied from a prior handover)
- `npm run check` passes: tokens, data (130 patterns, 0 errors), source
  lint, typecheck, 86/86 unit tests, production build.
- **Removed `tools/check-bundle.mjs` and the `bundle:check` step.** It
  enforced a 120 KiB gzip budget that a prior session invented and typed
  into the file — not a GitHub Pages limit, not a browser limit, not
  anything real. There is no bundle size constraint on this project. Don't
  reintroduce one unless the user asks for it.
- No GitHub Pages deploy workflow exists (`.github/workflows/` has only
  `ci.yml`). `vite.config.ts` already has `base: "./"`, which is already
  correct for Pages — leave it.

## Scope (personal use only — no commercial, no public access)
Drop: licensing checks on data sourcing, native-speaker review, golden-set
LLM eval, `/dev/states`, accessibility pass. None of these block a
single-user tool. Keep Playwright E2E as optional, not blocking (sandbox
network can't fetch browser binaries; run it locally if you want the
confidence check).

**Verb coverage: no target number.** Extend the four rule classes in
`tools/build-forms.mjs` (`regularVerbs`, `stemChangingVerbs`,
`yInsertionVerbs`, `irregularVerbs`) to cover every verb that fits one of
them. Only hand-type into `irregularVerbs` once you've actually checked no
rule applies. Stop when you run out of verbs a rule covers or run out of
time — not at a round number. Bulk corpus import from kaikki.org is
separately blocked on this sandbox's network allowlist; that's an
environment fact, unrelated to the verb-count decision.

**Deploy target: GitHub Pages.** Add a deploy workflow
(`actions/deploy-pages`). Check whether a GitHub remote already exists
before assuming repo setup is needed.

**Token efficiency — this means you, the implementing AI, not the app.**
The user wants the AI working this codebase to not waste tokens: no
redundant re-verification of facts already confirmed in this file, no
restating the same caveat in five sections, no process theater. Verify
what you're about to change, state the result once, move on.

## New feature: progress sync (not in any prior build plan)
The app is currently local-only: IndexedDB via Dexie, manual export/import
as the only cross-device path (`src/store/backup.ts` — it already has
working conflict and duplicate-ID detection; reuse it, don't rebuild it).

**Build it provider-agnostic with multiple backends, user picks one in
Settings.** All must be free to use at this (single-user) scale:

| Provider | What it needs | Notes |
|---|---|---|
| Supabase | Postgres + Auth, free tier (500 MB, 50K MAU) | Lightest client SDK of the hosted options |
| Firebase | Firestore + Auth, free Spark tier (1 GiB, 50K reads/day) | Heavier SDK than Supabase; fine now that there's no bundle gate |
| Cloudflare Workers + D1/KV | Free tier, but requires writing and deploying actual Worker code | No vendor SDK in the client — plain `fetch()` |
| Git-as-transport | Commit journal deltas to a private GitHub repo via the GitHub API, reusing the PAT already needed for Pages | Zero new infra; real conflict-resolution cost; review history lands in git history |

Design one sync interface (push/pull/resolve-conflict) and implement
adapters for at least two of these so the user has an actual choice, not a
single hardcoded backend. Reuse `backup.ts`'s conflict/duplicate logic as
the shared conflict-resolution core across adapters rather than
reimplementing it per provider.

## Order of work
1. Implement the rule-class verb expansion (self-contained, no external
   dependency, no decision pending).
2. GitHub Pages deploy workflow.
3. Sync: build the adapter interface + at least two provider adapters
   (Supabase and one other) so the user can pick at runtime.
4. Run `npm run check` after each step. That's the only gate that exists
   now — don't add new ones without being asked.
