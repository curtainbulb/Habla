# Changelog

## Unreleased (v2 rewrite)

- Removed voice entirely: no speech-to-text, text-to-speech, microphone
  capture, or ML/model dependency anywhere in the source tree. All
  interaction is now typed.
- Replaced the level model (A0–B1 letters) with a stage model (0–4 numeric),
  across the data model, prompts, UI, and settings.
- Review cards now split into `recall` and `cloze` kinds; both require typed
  input before reveal rather than passive reveal-and-self-rate. Cloze
  auto-checks live against the target word.
- Added a typed "try it in Spanish first" flow on the Result screen (replaces
  the old voice-based shadow drill), sharing a diff tokenizer with cloze
  checking.
- Added a `practiceModeOnly` setting and a no-key practice banner so learners
  without a provider key can use the pattern bank fully offline.
- Added a seeded conjugation-form validator (`data/forms.json`,
  `tools/build-forms.mjs`) — a ~34-verb seed, not yet the full target corpus.
- Expanded the conjugation-form seed from ~34 to 71 verbs (40 regular,
  31 irregular/orthographic), including stem-changers (pensar, volver,
  pedir, dormir, sentir) and y-insertion preterites (creer, leer,
  construir) that the regular-ending generator cannot derive correctly.
- Expanded the pattern bank from 10 to 130 entries (stages 0–2), each checked
  against the stage-coverage and orthography validators before being added;
  none are yet native-speaker reviewed.
- Added soft-delete Trash for journal entries (30-day retention, 8-second
  undo toast on delete) and a Copy action for generated Spanish.
- Added a Vitest unit-test suite (diff tokenizer, validators, FSRS scheduler
  wrapper, Dexie migration fixture, backup round-trip) and wired it into
  `npm run check` and CI.
- Added a Dexie v4 migration that snapshots pre-migration data under `meta`
  and clears live tables, rather than attempting a lossy automatic conversion
  from the old level/voice-era schema.
- Corrected the JavaScript bundle budget from 200 KiB to 120 KiB gzip, since
  this build has no speech/model runtime weight to budget for separately.
- Pinned `vitest` to 4.1.12 after an earlier version was found to carry a
  critical-severity advisory; `npm audit` is clean.

## v1 (superseded)

- Built the end-to-end local-first Spanish journal, review flow, settings,
  provider integrations, speech worker, backups, and installable PWA shell.
- Added design derivation, source and license notices, CI quality gates, and
  browser-flow coverage.
- Replaced the Workbox build dependency with a small owned service worker after
  its transitive audit findings had no safe in-range fixes. The worker keeps
  versioned shell caches, defers updates during review or recording, and bounds
  the same-origin WASM cache to two entries.
- Corrected the capture character-count browser assertion to derive its
  expected value from the fixture text.
- Added a small experimental practice bank with hidden answers and explicit
  review confirmation, plus data checks for complete dialect coverage.
- Updated Transformers.js to 4.3.2 to remove high-severity advisories present in
  4.2.0. This release was eight days old on the build date, so it is an explicit
  exception to the plan's fourteen-day dependency-age preference.
