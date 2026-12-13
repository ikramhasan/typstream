import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// typstream needs no configuration in the browser: the engine's worker, its wasm and fonts are
// `new URL(…, import.meta.url)` assets that Turbopack emits. The root tells Turbopack this app
// lives in a pnpm workspace, whose packages are symlinked from outside the app's directory.
//
// On the server (app/worksheet), the packages that read their own files stay out of the server
// bundle, so those files are on disk: @typstream/node's worker threads and engine, universe's
// package tarballs, mermaid's generator. In an app that is this `serverExternalPackages`; here,
// where they are workspace symlinks Turbopack bundles anyway, app/worksheet imports them where
// Turbopack doesn't look.
const config: NextConfig = {
  turbopack: { root: fileURLToPath(new URL("../..", import.meta.url)) },
  serverExternalPackages: ["@typstream/node", "@typstream/universe", "@typstream/mermaid"],
};

export default config;
