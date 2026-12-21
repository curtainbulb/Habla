# Architecture

```mermaid
flowchart TD
  UI["Preact app"] --> DB["IndexedDB via Dexie"]
  UI --> PROVIDER["Chosen translation provider"]
  UI --> VALIDATORS["Stage, dialect, orthography,\nand conjugation-seed validators"]
  UI --> PATTERNS["Static pattern bank (data/patterns.json)\npractice mode, no network calls"]
```

The static client is the security and persistence boundary. There is no Habla
backend. Habla has no speech, microphone, or audio dependency in this build —
all interaction is typed. Journal text and review history stay in IndexedDB.
Provider requests run from the browser with the learner's saved key; local
Ollama is available when configured. A learner without a provider key can use
Habla fully offline via practice mode, which only reads the static pattern
bank.

Data stores are versioned in Dexie. Each migration writes a pre-migration
snapshot into the local `meta` table before changing live tables; the v4
migration (voice removal, level→stage rename, card-kind split) snapshots and
clears rather than attempting a lossy automatic field conversion, since no
safe 1:1 mapping exists from the old shape. Backups contain entries,
sentences, cards, and review logs only; provider settings and keys are
excluded. Import validates schemas and references, merges records by ID in
one transaction, and aborts on same-ID content conflicts without overwriting
local data.

The Vite build emits a project-owned service worker that precaches the shell,
styles, and fonts only. There is no model or WASM runtime cache in this
build, and the service worker never caches provider (LLM) requests. Update
activation requires a visible user action and is held during review.

Validators are intentionally conservative and run entirely client-side on
generated or pattern-bank Spanish: stage coverage checks word-count and
forbidden-tense patterns against `data/stages.json`; the dialect check flags
cross-dialect pronoun/voseo misuse and lexical regionalisms against
`data/dialects.json`; orthography checks NFC normalization and inverted
punctuation; the conjugation check looks up verb-shaped words against a
generated seed (`data/forms.json`, `tools/build-forms.mjs`) and reports
anything not found as unverified rather than assuming it is correct. None of
these validators prove grammatical or semantic correctness — they are
heuristic flags, and the UI labels their output accordingly. Only explicit
learner confirmation creates a review card. Language data in `data/` is
experimental and has no native-speaker review.
