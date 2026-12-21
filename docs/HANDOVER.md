# Handover

Read this before touching anything. It tells you what is real, what is
verified, and exactly what is missing — not a sales pitch for the state of
the code.

## Start here

```sh
npm install
npm run check   # tokens, language-data, source-lint, typecheck, unit tests, build, bundle budget
npx vitest run   # 54/54 should pass
```

If either of those doesn't come back clean, something regressed since this
handover was written — don't assume the rest of this document is still
accurate until you've re-confirmed it yourself.

`docs/status.md` is the other document to read first — it has a longer,
itemized list of what's implemented vs. open. This file focuses on *how to
pick up the work*; `status.md` focuses on *what state it's in*.

## What this project is

Habla: a local-first Spanish learning journal. Write in English, get
stage-capped Spanish, review with typed recall + fill-the-gap cards on FSRS
spaced repetition. No backend, no account, no telemetry. IndexedDB only.

This is a **v2 rewrite** of an earlier voice-based version. Voice (STT, TTS,
microphone, any ML/model dependency) has been **completely removed**. If you
see anything referencing speech, Whisper, microphone, or dictation anywhere
in new work, that's a regression — check `docs/adr/0003-local-speech-model.md`
for why it was cut.

The authoritative spec is the build plan document (`Habla — Build Plan v2`)
that was the original input to this work — ask the person for it if it isn't
already in your context. Section numbers referenced below (e.g. "section
8.1") are from that document.

## What's actually done (verified, not just written)

- Full data model, stage system (0–4 replacing old A0–B1 levels), dialect
  profiles (es-419/es-MX/es-ES/es-AR), provider layer (Anthropic/OpenAI-
  compatible/Ollama) with Zod-validated responses, one JSON-repair retry, and
  **one stricter retry when the stage-coverage validator flags a violation**
  (risk register #3). Conjugation-form seed expanded to 71 verbs (see Known
  gaps #1 — still a seed, not the ~3000-verb target).
- All screens: Welcome, Capture, Entry/Result, Practice (typed try-it-first),
  Review (typed recall + cloze, both require input before reveal, not passive
  reveal), Journal (with Trash/undo), Progress (with pattern-bank practice),
  Settings (Providers/Learning/Data/Appearance/About).
- Validators: stage-coverage, dialect (cross-dialect pronoun/voseo/lexical
  misuse), orthography, and a **seeded** conjugation-form lookup
  (`data/forms.json`, ~34 verbs — see Known gaps, this is the single biggest
  content gap).
- IndexedDB via Dexie, versioned migrations (v4 removes voice/levels and
  snapshots pre-migration data rather than guessing a conversion), backup
  export/import with conflict detection, soft-delete Trash (30-day, 8s undo
  toast), 7-day export reminder, persisted diagnostics ring buffer.
- Top-level error boundary (`src/app/ErrorBoundary.tsx`) — never a blank page
  on a render crash, offers Reload/Export/Copy diagnostics.
- Service worker: shell-only precache, no model/WASM cache (nothing to
  cache in this build), update deferred during review.
- **54 passing unit tests** (Vitest) across diff tokenizer, all validators,
  FSRS scheduler wrapper, Dexie migration fixture (real seeded v3→v4 upgrade,
  not just typecheck trust), backup round-trip (conflict/duplicate/idempotency
  paths), stage-retry branching (mocked provider), export-reminder logic, and
  the error boundary's actual DOM output after a simulated crash.
- Pattern bank: 130 sentences (44/stage 0, 43/stage 1, 42/stage 2, 1/stage 3),
  each machine-checked against stage/orthography rules before being added.
- OSS docs (README, CONTRIBUTING, SECURITY, LICENSES, NOTICE, CHANGELOG,
  CODE_OF_CONDUCT, issue/PR templates, CI workflow) — all audited and
  corrected to match the actual v2 source, not left over from the old build.

## Known gaps — don't claim these are done

1. **Conjugation validator is a 71-verb seed, not ~3000.**
   `tools/build-forms.mjs` generates `data/forms.json`: 40 regular -ar/-er/-ir
   verbs (exact, rule-generated) + 31 hand-checked irregulars
   (present/preterite/imperfect only — grown this session from the original
   14 to add stem-changers and y-insertion preterites). Most real verb forms
   will correctly come back "unverified." To extend: add entries to the
   `regularVerbs`/`irregularVerbs` tables in that script and re-run it —
   don't hand-edit `data/forms.json` directly, it's generated. Bulk-sourcing
   from a licensed corpus (the build plan's section 8 names Wiktextract/
   kaikki.org) needs network access this sandbox didn't have; check the
   licensing table in the plan (CC BY-NC-SA vs CC BY-SA) before importing
   anything in bulk.

2. **No native-speaker review of any language content.** Pattern bank (130
   entries) and all 4 dialect profiles have empty `reviewedBy` fields
   throughout — correctly labeled Experimental in the UI. Don't fill in
   `reviewedBy` without an actual qualified reviewer; don't remove the
   Experimental labeling to make it look more finished than it is.

3. **No golden-set LLM evaluations.** Section 14 of the build plan wants a
   human-reviewed reference set per stage/dialect to catch prompt
   regressions. Needs a live provider call + human review; neither was
   available in this session.

4. **No `/dev/states` visual-regression route** (section 17). Building a real
   one needs an actual extracted, reusable component library — right now
   screen components (`SentenceCard`, etc.) are inlined in `screens.tsx`, not
   factored out. A states page without real component states would be
   hollow, so it wasn't built as a placeholder. If you tackle this, extract
   components first.

5. **No accessibility pass.** No axe, screen-reader, or Lighthouse run.

6. **Playwright e2e suite exists and was updated for v2** (routes, schema,
   removed the old mic-consent test) **but has never actually been executed
   in this environment** — the Playwright browser-binary download host
   (`cdn.playwright.dev`) was outside this sandbox's network allowlist. Its
   last confirmed state is "updated by code inspection," not "run and green."
   **Run it before trusting it**: `npx playwright install --with-deps && npm
   run test:e2e`.

7. **Risk register row #10 — multi-tab `BroadcastChannel` refresh — not
   built.** Dexie's own transactions prevent data corruption from concurrent
   tabs, but there's no live refresh signal between tabs (e.g., reviewing in
   one tab while Settings is open in another won't auto-refresh counts).
   Lower priority for a single-user local app, but it's a named, unmet spec
   item.

8. No hosted deployment, no configured private security-reporting contact, no
   named native-speaker code owners (`SECURITY.md` and `CODE_OF_CONDUCT.md`
   have placeholders — check them before this goes anywhere public).

## How to verify before you build on top of this

Don't trust a prior session's "done" claims (including this one) without
re-running the gates yourself — this exact mistake happened mid-project here:
an earlier summary claimed the review flow was complete when it was actually
reveal-only with no typed input, caught only when gaps were checked against
the spec line by line rather than assumed. The pattern that caught real bugs
in this project was: **write a test that would fail if the claim were false,
then run it** — not "it typechecks" or "it looks right."

```sh
npm run check        # must be green before any claim of "done"
npx vitest run        # 54/54 — if this number is lower, something regressed
npm audit --audit-level=moderate   # must be 0 vulnerabilities
```

`vitest` is pinned to `4.1.12` via a self-referential `overrides` entry in
`package.json` — this was necessary to route around a real npm/arborist
resolver bug on that version combined with a critical CVE on earlier
versions. Don't "simplify" this away without re-testing that `npm install`
and `npm audit` both still come back clean.

## A note on working style, since you're continuing this

Every real bug found in this project so far was found by either (a) actually
reading the spec section by section and checking the code against it
sentence by sentence, not skimming, or (b) writing a test specific enough
that it would fail if the code were wrong, and then watching it fail before
fixing it. Two genuine logic bugs (an accent-diff alignment bug in the diff
tokenizer, and an abbreviation-handling bug in sentence splitting) were only
caught this way — both passed typecheck and "looked right" on inspection.

If you're asked to mark something "done," the honest standard used
throughout this project was: don't claim it until you've run something that
would have told you if it were broken. A clean `tsc --noEmit` is necessary
but not sufficient.
