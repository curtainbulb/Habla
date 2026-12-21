# Security policy

## Reporting

Do not open a public issue for an exploitable security report. Send a private
report to the repository maintainer after the project is published. Include a
minimal reproduction and the affected release. No private contact is configured
in this starter repository yet.

## Security model

- Habla has no application server and does not collect telemetry.
- Provider keys are stored in IndexedDB, not localStorage, URLs, backups, or
  diagnostics. IndexedDB is not encrypted at rest: the key sits in plaintext on
  disk in the browser profile. Anyone who can execute script in the origin can
  read it, and so can anyone with local access to the device or browser
  profile (another OS user account, a backup of the profile folder, malware,
  or anyone who can open the browser's own storage inspector), without
  needing to run any script at all. There is no realistic at-rest encryption
  for this without asking the learner for a passphrase, which the app does
  not currently do. This is a deliberate tradeoff for a local-first app with
  no backend and no account, not an oversight, but remove the key from
  Settings on a shared or untrusted device.
- Journal content is sent only when the learner starts a provider request. A
  local Ollama endpoint can keep requests on-device.
- The static CSP permits HTTPS `connect-src` destinations because custom
  OpenAI-compatible providers are user-configurable. The app validates the
  configured URL and never sends a key to a different host.
- LLM output is Zod-validated and rendered as text. Model confidence and
  heuristic language checks (stage coverage, dialect, orthography, and a small
  seeded conjugation-form lookup) do not prove correctness; learners must
  confirm sentences before review.
- Habla has no speech, microphone, or audio dependency in this build.
- Dependencies are pinned in package.json and package-lock.json. CI runs
  `npm audit --audit-level=moderate` and blocks on reported moderate or higher
  vulnerabilities.
