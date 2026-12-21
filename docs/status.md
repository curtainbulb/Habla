# Build status

This source is a v2 rewrite of Habla: voice (speech-to-text, text-to-speech,
microphone capture) has been removed entirely and replaced with a typed-only
interaction model, per `Habla — Build Plan v2`. This document reflects the
actual state of that rewrite, not the plan's full target state. It should be
updated honestly as work continues — a stale status doc is worse than none.

## Implemented in source

- Voice fully removed: no STT, TTS, microphone, or ML/model dependency
  anywhere in the dependency graph or source tree.
- Stage model (0–4, replacing the old A0–B1 level letters) across the data
  model, prompts, UI, and settings.
- Provider layer: typed settings, runtime model lists, streaming adapters,
  Zod response validation, one repair attempt, per-sentence error isolation,
  response caching, and pre-send cost estimates shown to the user.
- Review: both `recall` and `cloze` cards require typed input before reveal;
  cloze auto-checks live against the target word via the shared diff
  tokenizer; recall shows a full word-level diff on reveal. Self-rating (1–4)
  schedules via FSRS (`ts-fsrs`).
- Typed "try it in Spanish first" on the Result screen (replaces the old
  voice-based shadow drill), gated to stage 1+, sharing the same diff
  tokenizer as cloze checking.
- Validators: stage-coverage (word budget, forbidden tenses), dialect
  (vosotros/voseo misuse, lexical-regionalism misuse), orthography (NFC,
  inverted punctuation), and a conjugation-form lookup against a generated
  seed (`data/forms.json`, 71 verbs — see Open acceptance gates).
- Practice mode: a `practiceModeOnly` profile setting and a Capture-screen
  banner let a learner with no provider key use the pattern bank fully
  offline; wired into Settings.
- Pattern bank: 130 hand-authored sentences (44/stage 0, 43/stage 1, 42/stage
  2, 1/stage 3), each run through the real stage/orthography validators
  before being committed. None are native-speaker reviewed
  (`reviewedBy` is empty on every entry) — see Open acceptance gates.
- IndexedDB persistence (Dexie), journal with soft-delete Trash (30-day
  retention, 8-second undo toast on delete), backup export/import with
  conflict and duplicate-ID detection, learner-confirmed review cards.
- Dexie v4 migration: a v1→v4 history exists; the v4 step (voice removal,
  level→stage, card-kind split) snapshots pre-migration data under a `meta`
  key rather than attempting a lossy automatic field conversion, and clears
  the live tables. This has a fixture-DB test (`src/store/database.test.ts`).
- Unit tests (Vitest): diff tokenizer, sentence splitting, stage/dialect/
  orthography/conjugation validators, FSRS scheduler wrapper, Dexie migration
  fixture, backup export/import round-trip (including conflict and duplicate
  rejection paths), build-forms verb-class generation (golden forms per
  class plus the helper functions). 86 tests, all passing as of this
  writing.
- Shell precache service worker with no model/WASM runtime cache (there is
  nothing to cache in this build); deferred updates during review.
- CI workflow: source/type/token/data/unit-test/build/bundle gates, dependency
  audit, and the Chromium/Firefox/WebKit Playwright suite declared (see Open
  acceptance gates for what has and hasn't actually been run).
- Community files: code of conduct, issue forms (including a dialect
  correction template matching the real es-419/es-MX/es-ES/es-AR profiles),
  PR template, security policy, contributing guide — all updated to match
  this build's actual dependencies and model.

## Open acceptance gates

- **Conjugation validator is a 71-verb seed, not the ~3000-verb target.**
  `tools/build-forms.mjs` generates `data/forms.json` from four closed,
  rule-driven classes rather than hand-typing each verb: 41 regular
  -ar/-er/-ir verbs (closed-form from ending rules), 10 stem-changing verbs
  (e>ie, o>ue, e>i, u>ue — one stressed-vowel swap rule, covering
  pensar/empezar/jugar/entender/perder/volver/sentir/dormir/pedir/seguir),
  3 y-insertion verbs (creer/leer/construir — the unstressed i between
  vowels becomes y in the preterite 3s/3p, per a stem-final-vowel rule), and
  17 genuinely suppletive verbs left hand-typed because no rule covers them
  (ser, estar, tener, ir, hacer, decir, poder, querer, saber, ver, dar,
  venir, poner, salir, conocer, traer, oír). Present/preterite/imperfect
  only. Most verb forms in real sentences will still correctly report as
  "unverified." Bulk-sourcing from a licensed corpus (Wiktextract/kaikki.org,
  per the build plan's licensing table) has not been done — the rule classes
  make it cheaper to add the next few dozen verbs, but don't replace bulk
  sourcing for reaching ~3000.
- **No native-speaker review of any language content.** The pattern bank (130
  entries) and all four dialect profiles are machine-checked against the
  stage/orthography rules but have empty `reviewedBy` fields throughout. The
  UI correctly labels this Experimental; it should not be promoted out of
  that label without an actual qualified reviewer.
- **No golden-set LLM evaluations.** The build plan calls for a human-reviewed
  set of reference sentences per stage/dialect to catch prompt regressions;
  this requires a live provider call and a human reviewer, neither of which
  has been exercised here.
- **No `/dev/states` visual-regression route.** Building a real one needs an
  actual extracted component library (current UI components are inlined in
  screen files, not factored out as a reusable set); a placeholder states page
  without real component states would not be useful and was not built.
- **Accessibility**: no axe, screen-reader, or Lighthouse pass has been run.
- **E2E suite**: the Playwright spec file has been updated to match the v2
  routes and schema (practice route rename, stage field, removed
  mic-consent test) by direct inspection, but has not actually been executed
  in this environment — Playwright's browser binaries could not be downloaded
  here (the download host is outside this sandbox's network allowlist). CI
  installs them and should run the suite on push; that has not yet happened.
- **No hosted deployment**, configured private security-reporting contact, or
  named native-speaker code owners.
- Multi-tab conflict handling, local-day/DST boundary behavior for daily
  review limits, persistent-storage reminders beyond the one `storage.persist`
  call, and IndexedDB quota-exceeded recovery have not been specifically
  tested.

## Validation recorded for this workspace

- `npm run check` passes: design-token, language-data, source-lint, TypeScript,
  unit-test, production-build, and bundle-budget gates all green. Bundle:
  ~106 KB gzip JS against a 120 KB budget.
- `npm audit --audit-level=moderate` reports zero vulnerabilities (vitest was
  pinned to 4.1.12 after an earlier version was found to carry a critical
  advisory; fake-indexeddb and all other dev/runtime deps are clean).
  86/86 unit tests pass, including a real Dexie-backed v3→v4 migration
  fixture test and a backup round-trip test exercising conflict/duplicate/
  idempotency paths.
- Playwright spec file exists and was updated for v2, but has not been
  executed in this environment (see Open acceptance gates above). Its last
  confirmed state is "updated by inspection," not "run and green."
