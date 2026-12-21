# ADR 0001: Static, local-first PWA foundation

Status: Accepted

## Context

Habla has no account or server requirement. The product must remain usable for
review when offline, and journal text must not leave the device without an
explicit provider choice. The initial build needs a small, typed toolchain and
an interface foundation that can ship as static files.

## Decision

- Build with Vite, Preact, and strict TypeScript.
- Use a static deployment with hash routes; add no application backend.
- Keep UI colors in one CSS token file and check foreground contrast in both
  explicit themes.
- Self-host IBM Plex Mono and Source Serif 4 under their OFL licenses.
- Keep model and provider identifiers out of source constants; provider model
  lists will be fetched at runtime when the provider milestone is implemented.

## Consequences

- The browser owns client-side persistence and all device audio.
- Cloud translation requires a user-supplied key and direct browser access to
  that provider. A local provider can avoid sending text outside the device.
- Static hosting must supply response headers for the deployed application.
- Browser-specific features need capability detection and a typed fallback.

## Verified package choices

Versions are pinned exactly and were published at least 14 days before the
2026-11-04 build date: Vite 8.3.4, Preact 11.0.1, TypeScript 7.0.2,
@preact/preset-vite 2.10.6, Playwright 1.64.1, @types/node 24.19.2, and the
5.3.0 Fontsource packages.

## Sources

- https://www.npmjs.com/package/vite?activeTab=versions
- https://www.npmjs.com/package/preact?activeTab=versions
- https://www.npmjs.com/package/typescript?activeTab=versions
- https://www.npmjs.com/package/%40preact/preset-vite
- https://www.npmjs.com/package/%40fontsource/ibm-plex-mono?activeTab=versions
- https://www.npmjs.com/package/%40fontsource/source-serif-4?activeTab=versions
- https://preactjs.com/guide/v11/getting-started/
- https://www.npmjs.com/package/%40playwright/test?activeTab=versions
- https://playwright.dev/docs/browsers
- https://www.npmjs.com/package/%40types/node?activeTab=versions
