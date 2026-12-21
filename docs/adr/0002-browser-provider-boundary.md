# ADR 0002: Direct browser provider calls

Status: Accepted with a documented limitation

## Context

The product has no backend. Translation therefore requires a user-configured
provider, and a static client cannot keep a user key secret from the browser
that uses it.

## Decision

- Call Anthropic and OpenAI-compatible APIs from the browser only after the
  learner selects a provider and starts an entry.
- Store the provider key in IndexedDB; exclude it from backups and diagnostics.
- Keep the provider URL user-configurable for OpenAI-compatible services,
  while accepting HTTPS or localhost HTTP only.
- Use a `connect-src` HTTPS allowance because static CSP headers cannot be
  generated from a user-selected custom host.

## Consequences

The key remains accessible to script executing in the app origin. The CSP,
text-only rendering, dependency audit, and no-third-party-script policy reduce
exposure but do not remove it. A backend proxy would change this trade-off and
is outside the static, no-account product decision.

## Sources

- Anthropic browser authentication: https://docs.anthropic.com/en/api/getting-started
- Anthropic model discovery: https://docs.anthropic.com/en/api/models-list
