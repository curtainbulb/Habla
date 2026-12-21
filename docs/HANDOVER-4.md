# Handover — Habla v2, continued (session 4)

Read `docs/HANDOVER.md`, `docs/status.md`, `docs/HANDOVER-2.md`, and
`docs/HANDOVER-3.md` first; this document only covers what changed since
HANDOVER-3. Same standard as before: nothing below is marked done without
having actually run `npm run check` and, for anything with a correctness
claim attached, a negative control (break the fix on purpose, confirm the
right thing fails, then restore it and confirm green again).

## What changed this session

**`tools/build-forms.mjs` — the verb-class refactor HANDOVER-2 recommended
and HANDOVER-3 explicitly deferred ("do this before adding verb #72
onward").** The generator is now four closed, rule-driven classes instead of
one closed-form regular-ending generator plus one hand-typed table of 31
irregulars:

1. `regularVerbs` — unchanged: closed-form -ar/-er/-ir generation.
2. `stemChangingVerbs` — one stressed-vowel swap (e>ie, o>ue, e>i, u>ue)
   applied to every present-tense person except nosotros/vosotros, plus the
   -ir subclass's secondary preterite 3s/3p reduction and the -ar/-car/-gar/
   -zar 1s-preterite spelling fix. 10 verbs: `pensar`, `empezar`, `jugar`,
   `entender`, `perder`, `volver`, `sentir`, `dormir`, `pedir`, `seguir`.
3. `yInsertionVerbs` — stems ending in a vowel can't carry a bare "ió"/
   "ieron"; the unstressed i becomes y, and whether the other preterite
   persons also need a hiatus accent depends on whether the stem's final
   vowel is strong (a/e/o) or weak (u). 3 verbs: `creer`, `leer`,
   `construir`.
4. `irregularVerbs` — reduced from 31 hand-typed verbs to 17: only verbs
   with no productive rule above (`ser`, `estar`, `tener`, `ir`, `hacer`,
   `decir`, `poder`, `querer`, `saber`, `ver`, `dar`, `venir`, `poner`,
   `salir`, `conocer`, `traer`, `oír`). `gustar` moved to `regularVerbs`
   (it's a fully regular -ar verb; it had no reason to be hand-typed).

The generation logic is also now split from the CLI/I/O: `generateEntries()`
and `selfCheck()` are pure, exported, and importable without running the
script or touching disk (`tools/build-forms.mjs` only writes
`data/forms.json` / prints progress when executed directly, guarded by an
`import.meta.url` check). This is what makes the new test file possible.

**A real, previously-invisible bug was found and fixed, not introduced.**
Diffing the new generator's output against the previously-committed
`data/forms.json` turned up exactly two differences: `llegar` and `pagar`
(both plain regular -ar verbs, not hand-typed irregulars). The old generator
never applied the standard -gar 1s-preterite spelling fix (g→gu before é, to
keep the hard /g/ sound: "jugué", not "jugé") anywhere outside the
hand-typed irregular table, so it silently produced the non-words "llegé"
and "pagé" instead of the correct "llegué" and "pagué". This went unnoticed
because the pattern bank (130 sentences) never happens to use either form —
confirmed by grepping `data/patterns.json` for both the old and new forms
before treating this as safe to ship. The new generator applies the
1s-preterite spelling fix (c>qu, g>gu, z>c) to every applicable verb, not
just the stem-changing/hand-typed ones, which is what caught this.

**New `tools/build-forms.test.ts`** (20 tests) — golden-form assertions per
class (pensar, volver, sentir, dormir, seguir, empezar, jugar, creer,
construir, and the llegar/pagar fix above), two unit tests on the helper
functions (`swapStressedVowel`, `fixPreteriteFirstPersonSpelling`,
`fixGuirPresentFirstPersonSpelling`), and one test that deliberately pins
down what `selfCheck()` does *not* catch (see "A real negative-control
finding" below). `vitest.config.ts`'s `include` glob widened from
`src/**/*.test.{ts,tsx}` to also match `tools/**/*.test.{ts,tsx}` — this
was the only config change needed to get it running under `npm run test`/
`npm run check`.

**A real negative-control finding, worth stating so it isn't re-learned:**
the existing self-check (every verb produces 18 forms, no duplicate
{tense,person} tuples) only guards *structural* shape. It does not catch a
linguistically wrong but still well-formed substitution — e.g. pointing
`sentir` at pattern `"e>ue"` instead of `"e>ie"` produces a wrong-but-valid
18-form verb (`suento` instead of `siento`) and the self-check passes
anyway (confirmed: `selfCheck()` returns `[]` on it). This is why the new
test file carries explicit golden-form assertions per verb class rather
than relying on the self-check alone, and why one test in
`tools/build-forms.test.ts` pins this boundary down explicitly (so a future
session doesn't mistake "self-check passes" for "conjugation is correct").
Four negative controls were run against the real rule set this session,
each confirmed to fail the relevant test and then restored:
- wrong stem-change pattern on an -ir verb (sentir e>ie → e>ue) — caught
  only once a present-tense golden assertion for sentir was added (the
  original test set checked sentir's preterite only; this gap was found,
  not assumed, by running the control before trusting the suite)
- removing the -gar 1s-preterite fix — caught (3 tests fail)
- applying present y-insertion to creer (should only apply to -uir verbs)
  — caught (1 test fails)
- disabling the -guir orthographic drop (sigo→siguo) — caught (2 tests
  fail)

**Verification performed:** `node tools/build-forms.mjs` run and its output
diffed byte-for-byte against the pre-session `data/forms.json` (only the
llegar/pagar fix differs, confirmed above); `npm run check` green (all 7
gates); `npm audit --audit-level=moderate` reports 0 vulnerabilities; 86/86
unit tests pass (66 pre-existing + 20 new); bundle 108,767 bytes gzip
against the 122,880-byte budget (unaffected — this is a build-time tool, not
app bundle code).

## Not done — carried forward

- **Bulk-sourcing from Wiktextract/kaikki.org** still needs network access
  this sandbox doesn't have, and the CC BY-NC-SA vs. CC BY-SA licensing
  split in the build plan's section 8 still needs checking before import.
  Unchanged from HANDOVER-2/3. The refactor this session makes verb #72
  onward cheaper to add by rule where a rule applies (most -ar/-er/-ir
  stem-changers and all y-insertion verbs going forward), but doesn't
  replace bulk-sourcing for reaching the ~3000-verb target — closed rule
  classes still top out at a few dozen more verbs before the suppletive
  tail dominates.
- Everything else listed under "Open acceptance gates" in `docs/status.md`
  (no native-speaker review, no golden-set LLM evaluations, no
  `/dev/states` route, no accessibility pass, Playwright not actually
  executed in this environment, no hosted deployment) — unchanged, not
  touched this session.
- `docs/status.md` itself should be updated to reflect the new verb-class
  structure (currently describes the conjugation seed only in terms of
  "40 regular + 31 hand-checked"); I did not edit it this session to keep
  this handover's diff legible, but whoever picks this up next should
  update that paragraph before relying on it as current.

## Standing rule, restated again

Don't hand-roll what should be generated — and when you do replace a
hand-rolled thing with a generated one, diff the new output against the old
byte-for-byte before trusting it, because the diff is itself a test: it
either shows nothing (your refactor is a pure rewrite) or shows you exactly
what changed and forces you to justify each change. Run the negative
control, not just the positive one, and don't assume a passing self-check
means the output is linguistically correct — check what the self-check
actually checks before leaning on it.
