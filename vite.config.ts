import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { hablaPwa } from "./tools/vite-pwa.ts";

export default defineConfig({
  base: "./",
  plugins: [
    preact(),
    hablaPwa(),
  ],
  build: {
    sourcemap: false,
    target: "es2022",
    assetsInlineLimit: 0,
  },
});
