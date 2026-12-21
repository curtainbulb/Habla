# Third-party licenses

| Package | License | License text |
| --- | --- | --- |
| `@fontsource/ibm-plex-mono` 5.3.0 | SIL Open Font License 1.1 | `licenses/IBM-Plex-Mono-OFL.txt` |
| `@fontsource/source-serif-4` 5.3.0 | SIL Open Font License 1.1 | `licenses/Source-Serif-4-OFL.txt` |
| `preact` 11.0.1 | MIT | Distributed with the package |
| `dexie` 4.4.7 | Apache-2.0 | Distributed with the package |
| `ts-fsrs` 5.4.2 | MIT | Distributed with the package |
| `zod` 4.6.7 | MIT | Distributed with the package |
| `@playwright/test` 1.64.1 | Apache-2.0 | Distributed with the package |
| `vite` 8.3.4 | MIT | Distributed with the package |
| `@preact/preset-vite` 2.10.6 | MIT | Distributed with the package |
| `typescript` 7.0.2 | Apache-2.0 | Distributed with the package |
| `vitest` 4.1.12 (dev only) | MIT | Distributed with the package |
| `fake-indexeddb` 6.2.6 (dev only) | MIT | Distributed with the package |

The service worker is project code in `tools/vite-pwa.ts`; it has no runtime
dependency.

The font packages provide the actual OFL 1.1 texts. Their license files are
copied into `licenses/` for source distributions. Habla has no speech or ML
model dependency in this build; no model license applies.
