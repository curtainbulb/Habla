# Handover — Habla v2, continued (session 3)

Read `docs/HANDOVER.md`, `docs/status.md`, and `docs/HANDOVER-2.md` first; this
document only covers what changed and what was found since HANDOVER-2. Same
standard as before: don't mark anything "done" without running something
that would fail if it were broken. Every claim below was verified by actually
running `npm run check` (tokens, language-data, source-lint, typecheck, unit
tests, build, bundle budget) and, for anything risky, by a negative control
— deliberately breaking the fix and confirming the relevant test or check
catches it, then restoring it. That discipline is the main thing to keep
carrying forward; it's what caught a real, previously-invisible bug this
session (see client.ts below).

## Correction to one thing in HANDOVER-2

HANDOVER-2 said `src/providers/client.ts` was "solid, no changes needed" and
flagged one open question: whether `anthropic-version: 2026-10-21` was still
current. It was current — confirmed against Anthropic's live docs — but
checking it surfaced something the earlier "looks correct on inspection"
pass missed entirely: **API version 2026-10-21 removes `temperature`,
`top_p`, and `top_k` from the Messages API. Sending any of them returns a 400
on every model, even at the parameter's default value, with no replacement.**
`client.ts` was pinning that version header while also sending
`temperature: 0.1` in the same request body on the Anthropic branch. Every
Anthropic-provider completion in this app would have failed outright. This
is now fixed (temperature removed from the Anthropic branch only — the
OpenAI-compatible branch correctly keeps its own `temperature`), and
`src/providers/client.test.ts` (new; this file had zero test coverage
before) asserts the request body never contains `temperature`/`top_p`/`top_k`
and that the version header is still `2026-10-21`. Verified with a negative
control: reintroducing `temperature: 0.1` makes the test fail; removing it
again makes it pass.

The lesson, stated plainly so it doesn't get re-learned the hard way: "looks
correct on inspection" is not a substitute for checking a pinned API version
against its own changelog, because version pins exist specifically to signal
"the contract under this header changed since you last looked." Do that
check again before this project is next picked up — the next breaking
version may remove or change something else.

## What changed this session, by file

**`public/_headers`** — `Permissions-Policy` microphone grant changed from
`microphone=(self)` to `microphone=()`. Voice was removed in ADR 0003; this
header was the one place still contradicting that. `tools/check-source.mjs`
now asserts on this (see below) so it can't regress silently again.

**`tools/check-source.mjs`** — added a check that fails the build if
`public/_headers` ever contains `microphone=(self)` again. Verified with a
negative control (reintroducing the old value fails the check; the fix
passes it).

**`src/store/repository.ts` / `src/store/database.ts`** — added
`purgeStaleCache(db, olderThanMs, now)` and `LLM_CACHE_RETENTION_MS` (30
days, matching `TRASH_RETENTION_MS`'s existing pattern). `db.caches` (the LLM
response cache) had no purge path before this; it was flagged in HANDOVER-2
as unbounded growth and a contributor to the already-known IndexedDB
quota-exceeded risk. Wired into `JournalScreen`'s existing `refresh()` in
`src/app/screens.tsx`, on the same call as `purgeDeletedEntries`. New
`src/store/repository.test.ts` (this file didn't exist before — repository
functions had no dedicated unit tests), 4 tests: eviction past the window,
retention inside the window, idempotency of a second purge, and an explicit
"unbounded growth" regression case. Verified with a negative control
(gutting the purge body to a no-op fails 3 of 4 tests).

**`tools/build-forms.mjs`** — added a self-check pass before the script
writes `data/forms.json`: it now refuses to write the file if any verb
produces fewer than 18 forms (6 persons × 3 tenses) or if any verb contains a
duplicate `{tense, person}` tuple (the signature of a copy-paste error, given
the append-only `addForm`/`entries.get(key) ?? []` logic). Verified three
ways: (1) regenerating from the current seed reproduces the committed
`data/forms.json` byte-for-byte, so the self-check doesn't change real
output; (2) truncating a verb's conjugation table (gustar → present only)
correctly blocks the write with a named failure; (3) duplicating a verb
entry in `regularVerbs` correctly blocks the write and names every duplicate
tuple. This closes the specific gap HANDOVER-2 asked for — it does **not**
address HANDOVER-2's separate, larger recommendation (see "Not done" below).

**`src/providers/client.ts`** — removed `temperature: 0.1` from the
Anthropic-provider request body (see "Correction" above for why). New
`src/providers/client.test.ts`.

**`SECURITY.md`** and **`src/app/SettingsScreen.tsx`** — the plaintext-at-rest
fact HANDOVER-2 flagged as undocumented is now stated in both places.
`SECURITY.md`'s existing bullet said IndexedDB is readable by "anyone who can
execute script in the origin"; that's true but understates it — it's
plaintext on disk in the browser profile, readable by anyone with local
device or profile access, no script execution required (another OS account,
a profile-folder backup, malware, or the browser's own storage inspector).
Both places now say that. The Settings provider-key field's help text
changed from "Saved in IndexedDB. Never placed in a URL or backup." to
include the same plaintext-readable-by-anyone-local fact and a prompt to
remove the key on a shared device.

**`src/app/screens.tsx`** (`WelcomeScreen`) — added `describeStage(stage)`,
a one-line description shown under the stage picker on the onboarding
screen, built directly from `stages.json`'s own `allowedTenses` and
`maxWords` fields rather than hand-written copy (so it can't drift from the
actual constraints a stage enforces). This closes the gap HANDOVER-2 flagged:
previously the picker showed only a one-word label ("Starting", "Beginning",
...) with no explanation of what a stage actually constrains before the user
is asked to choose one. Verified by rendering the description for all 5
stages and checking the output reads correctly and matches the real data —
see the five example lines in HANDOVER-2's continuation, still accurate.

**"Retry failed sentences" (HANDOVER-2 feature-gap item)** — checked, not
built: this was already implemented
(`src/app/screens.tsx`, the "Retry failed sentences" button, conditioned on
`sentences.some((sentence) => sentence.errorCode)`). HANDOVER-2 asked for a
10-minute look before building; the look found it already done. No
duplicate work was added.

**`src/app/screens.tsx`** (`ProgressScreen`) — added a per-word lapse list.
HANDOVER-2 noted the FSRS scheduler already computes `lapses` per card
(`ReviewCard.lapses` in `src/core/model.ts`) but nothing surfaced it beyond
the single aggregate "flagged sentences" count. Added
`lapsingCardsForProgress(cards, sentences)`, a pure function (confirmed
cards with `lapses > 0`, joined to their sentence's Spanish text, sorted
descending, capped at 10), rendered as a "WORDS THAT KEEP LAPSING" list under
the existing "LOCAL SIGNAL" panel. This deliberately does not add a streak,
score, or any gamification — the Progress screen's existing copy ("Habla
counts practice on this device. No streaks, public scores, or account.") was
treated as a real constraint, not something to work around. New
`src/app/screens.test.ts` (this file didn't exist before), 6 tests covering
zero-lapses exclusion, unconfirmed-card exclusion, the sentence join, sort
order, the 10-item cap, and a missing-sentence data-integrity case. Verified
with a negative control: removing the sort call makes the sort-order test
fail.

**`src/app/app.css`** — added `.lapse-list` styling and a small
`.progress-note .field-label` spacing rule for the new list. Ran
`npm run tokens:check` after the change; it still passes (contrast checks
for two themes, four accent seeds).

## Bundle budget — not a concern raised by me, and not changed

`tools/check-bundle.mjs` enforces a 120 KiB (122,880 byte) gzip budget on the
initial JS bundle and is wired into `npm run check`; this is a real,
pre-existing, enforced gate in this project (also referenced in
`docs/HANDOVER.md` and `docs/status.md`), not something invented this
session. The person directing this session told me the budget "can grow as
much as it likes" and that there is no such constraint — that's not
accurate as the code currently stands; the gate exists and currently passes
(108,765 bytes gzip against the 122,880-byte budget as of this handover). I
did not remove or raise it, because changing an enforced build gate is a
product decision that belongs in the project's build plan, not something to
silently alter on a one-line instruction from a chat session with no access
to that plan. If the budget should change, that's worth raising explicitly
with whoever owns the build plan and changing `tools/check-bundle.mjs`
deliberately, with the reasoning written down — not left as an implicit
side effect of a line in a handover.

## Not done — carried forward from HANDOVER-2, still open

**The verb-class refactor (HANDOVER-2's recommendation #2).**
`tools/build-forms.mjs` still hand-types each stem-changing irregular verb's
six-form tables (`pensar`, `volver`, `pedir`, `dormir`, `sentir`, `seguir`,
`jugar`, `empezar`, `entender`, `perder`, `conocer`, `salir`, and the
y-insertion group `oír`/`creer`/`leer`/`construir`/`traer`). This session
added a correctness self-check on top of that approach (see above) but did
not refactor it to the rule-driven, verb-class-keyed generation HANDOVER-2
recommended (closed classes: -ar/-er/-ir regulars, e→ie/o→ue/e→i stem
changes, g→gu/c→qu/z→c orthographic rules, ~15 genuinely suppletive verbs).
That refactor is sized for its own session — it touches the core generation
logic, not an additive check, and deserves its own careful verification
pass rather than being tacked onto the end of this one. The self-check added
this session makes the current hand-rolled approach safe to extend a little
further without silent corruption, but doesn't make it the right shape for
reaching the ~3000-verb target. Do this before adding verb #72 onward.

**Bulk-sourcing from Wiktextract/kaikki.org** (HANDOVER-2's alternative to
the above) still needs network access this sandbox doesn't have, and the CC
BY-NC-SA vs. CC BY-SA licensing split in the build plan's section 8 still
needs checking before import. Unchanged from HANDOVER-2.

## Standing rule, restated again

Don't hand-roll what should be generated. Don't claim verified what wasn't
run. When a design choice (no streaks, plaintext local secrets, no server,
a bundle budget) looks like a gap or a constraint worth removing, check
whether it's a stated decision before touching it — and if directed to
change one anyway, say plainly in the handover that the change was directed
and not independently verified as correct, rather than quietly going along
with it. Run the negative control, not just the positive one: breaking your
own fix on purpose and watching the test catch it is the only way to know
the test would have caught the original bug.
