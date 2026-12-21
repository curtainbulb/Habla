import { createHash } from "node:crypto";
import type { Plugin } from "vite";

const precacheLimitBytes = 2 * 1024 * 1024;
const precachePattern = /\.(?:js|css|svg|woff2?|webmanifest|png|ico)$/i;

function assetSize(source: string | Uint8Array): number {
  return typeof source === "string" ? Buffer.byteLength(source) : source.byteLength;
}

function shellWorker(cacheVersion: string, assets: string[]): string {
  return `
const SHELL_CACHE = "habla-shell-${cacheVersion}";
const SHELL_ASSETS = ${JSON.stringify(assets)};
const SHELL_URLS = new Set(SHELL_ASSETS.map((path) => new URL(path, self.registration.scope).href));
const INDEX_URL = new URL("index.html", self.registration.scope).href;

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) client.postMessage(message);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll([...SHELL_URLS]);
    } catch (error) {
      await caches.delete(SHELL_CACHE);
      throw error;
    }
    await notifyClients({ type: "OFFLINE_READY" });
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const oldShellCaches = (await caches.keys()).filter((name) => name.startsWith("habla-shell-") && name !== SHELL_CACHE);
    await Promise.all(oldShellCaches.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache LLM API requests (build plan section 29) — those always go
  // to the configured provider's origin, which fails the same-origin check
  // above and falls through uncached by construction.

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match(INDEX_URL)) ?? fetch(request);
    })());
    return;
  }

  if (SHELL_URLS.has(request.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      return (await cache.match(request)) ?? fetch(request);
    })());
  }
});
`;
}

export function hablaPwa(): Plugin {
  return {
    name: "habla-pwa",
    apply: "build",
    generateBundle(_options, bundle) {
      const assets = new Set(["./index.html", "./icon.svg", "./manifest.webmanifest"]);
      for (const output of Object.values(bundle)) {
        if (output.type === "chunk") {
          if (precachePattern.test(output.fileName) && Buffer.byteLength(output.code) <= precacheLimitBytes) {
            assets.add(`./${output.fileName}`);
          }
        } else if (precachePattern.test(output.fileName) && assetSize(output.source) <= precacheLimitBytes) {
          assets.add(`./${output.fileName}`);
        }
      }

      const orderedAssets = [...assets].sort();
      const cacheVersion = createHash("sha256").update(orderedAssets.join("\n")).digest("hex").slice(0, 12);
      this.emitFile({ type: "asset", fileName: "sw.js", source: shellWorker(cacheVersion, orderedAssets) });
    },
  };
}
