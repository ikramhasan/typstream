/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
const here = fileURLToPath(new URL(".", import.meta.url));

// Cross-origin isolation: without it browsers coarsen performance.now() to 100 µs,
// too coarse for heal's per-token budgets (PLAN.md §1). The engine's wasm may want
// SharedArrayBuffer later too. Same-origin resources only: the engine worker, its
// wasm and fonts are all served from here.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// Workspace packages resolve to their source, like tsconfig.base.json's paths: no
// build step before `dev`, and edits to heal hot-reload into the playground. The
// engine's `new Worker(new URL("./worker.js", import.meta.url))` finds worker.ts
// next to its source the same way. engine-wasm is the exception: it is the Rust
// crate's build output (`dist/`), resolved through its package.json.
export default defineConfig({
  // Tailwind for the editor page: the editor's UI is the website's registry components (#176).
  plugins: [react(), tailwindcss()],
  resolve: {
    // The website's components import React from its own node_modules: one copy.
    dedupe: ["react", "react-dom"],
    alias: [
      // The editor's UI as an app installs it: the registry's source in apps/website (`@/components/…`).
      { find: /^@\/(.*)$/, replacement: `${root}apps/website/$1` },
      { find: "@typstream/corpus/stream", replacement: `${root}corpus/src/stream.ts` },
      { find: "@typstream/mindmap/react", replacement: `${root}packages/mindmap/src/react.tsx` },
      { find: "@typstream/engine/prefetch", replacement: `${root}packages/engine/src/prefetch.ts` },
      { find: "@typstream/docx/clipboard", replacement: `${root}packages/docx/src/clipboard.ts` },
      {
        find: /^@typstream\/(core|heal|engine|docx|html-compat|dom|react|universe|mindmap|edu|google-fonts|syntax|editor-core|editor-react)$/,
        replacement: `${root}packages/$1/src/index.ts`,
      },
    ],
  },
  // The corpus is loaded through import.meta.glob from outside the app.
  server: { headers, fs: { allow: [root] } },
  preview: { headers },
  // The engine worker is a module worker; its chunks must be ES modules too.
  worker: { format: "es" },
  // Corpus documents are lazy chunks; the adversarial ones are big on purpose.
  // Two pages: the stream playground and the editor's (editor.html).
  build: {
    chunkSizeWarningLimit: 2048,
    rollupOptions: { input: { main: `${here}index.html`, editor: `${here}editor.html` } },
  },
  test: { include: ["src/**/*.test.ts"] },
});
