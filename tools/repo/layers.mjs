// The package layers of PLAN.md §4.1, as data. `.dependency-cruiser.mjs` turns
// this into import rules and `check-layers.mjs` checks package.json against it.
//
// `deps` is the "Deps" column of §4.1: the only workspace packages a package may
// import. Deps must sit in a lower layer, or in the same layer when §4.1 says so
// (engine → engine-wasm, node → engine, react → dom, typstream → react). Packages that don't exist yet
// are listed so their rules are in place before their code is.
//
// `testDeps` are packages only the package's tests (`__tests__/`) may import too, as
// devDependencies: html-compat's and google-fonts' tests compile documents with the engine, the
// engine's load the vendored Typst packages, and dom's mount the plugins typstream ships and google-fonts
// (with engine-wasm's script fonts as a font catalogue's files).
//
// `fixed` marks the packages released in one fixed version group (PLAN §10.4).
// Changesets rejects names that don't exist yet, so .changeset/config.json lists
// only the ones that do; check-layers.mjs keeps the two in sync.
//
// Adding a package: add a row here, plus a `fixed` entry in .changeset/config.json
// if its row says so.

/** Layer names, lowest first. */
export const LAYERS = ["contracts", "language", "runtime", "content", "bindings", "integrations"];

/** Index of the bindings layer: nothing below it may import React. */
export const BINDINGS = LAYERS.indexOf("bindings");

/**
 * Keyed by directory under `packages/`.
 * @type {Record<string, { name: string, layer: number, deps: string[], testDeps?: string[], fixed?: boolean }>}
 */
export const PACKAGES = {
  core: { name: "@typstream/core", layer: 0, deps: [], fixed: true },
  heal: { name: "@typstream/heal", layer: 1, deps: ["core"], fixed: true },
  syntax: { name: "@typstream/syntax", layer: 1, deps: ["core"] },
  engine: {
    name: "@typstream/engine",
    layer: 2,
    deps: ["core", "heal", "engine-wasm", "docx"],
    testDeps: ["universe"],
    fixed: true,
  },
  "engine-wasm": { name: "@typstream/engine-wasm", layer: 2, deps: [] },
  // The DOCX writer (#131): OOXML from engine-wasm's document model. The engine's server loads it on an export.
  docx: { name: "@typstream/docx", layer: 2, deps: [], fixed: true },
  // Its tests load the vendored Typst packages through a plugin, as an app's server would.
  node: {
    name: "@typstream/node",
    layer: 2,
    deps: ["core", "heal", "engine", "engine-wasm", "docx"],
    testDeps: ["universe"],
  },
  universe: { name: "@typstream/universe", layer: 2, deps: ["core"] },
  // Its tests render its documents as static HTML with @typstream/node, as an app's server does.
  edu: { name: "@typstream/edu", layer: 3, deps: ["core"], testDeps: ["engine-wasm", "html-compat", "node"] },
  "html-compat": { name: "@typstream/html-compat", layer: 3, deps: ["core"], testDeps: ["engine-wasm", "universe"] },
  "google-fonts": { name: "@typstream/google-fonts", layer: 3, deps: ["core"], testDeps: ["engine-wasm"] },
  // Content, like edu. Its tests run its generator (pele) in the engine's server as the worker does, with
  // engine-wasm and html-compat, and on a server with @typstream/node.
  mermaid: {
    name: "@typstream/mermaid",
    layer: 3,
    deps: ["core"],
    testDeps: ["engine-wasm", "engine", "heal", "html-compat", "node"],
  },
  dom: {
    name: "@typstream/dom",
    layer: 4,
    deps: ["core", "engine"],
    testDeps: ["html-compat", "edu", "universe", "google-fonts", "engine-wasm"],
    fixed: true,
  },
  react: {
    name: "@typstream/react",
    layer: 4,
    deps: ["core", "dom", "engine"],
    testDeps: ["html-compat"],
    fixed: true,
  },
  // Bindings, though it is a content plugin like edu: its `./react` entry is a React component. Its
  // tests mount it the way apps do, through the engine, dom and react.
  mindmap: {
    name: "@typstream/mindmap",
    layer: 4,
    deps: ["core"],
    testDeps: ["heal", "engine-wasm", "engine", "dom", "react"],
  },
  typstream: {
    name: "typstream",
    layer: 4,
    deps: ["react", "engine", "engine-wasm", "heal", "html-compat", "universe"],
    fixed: true,
  },
  ai: { name: "@typstream/ai", layer: 5, deps: ["core", "heal"] },
  codemirror: { name: "@typstream/codemirror", layer: 5, deps: ["syntax", "engine"] },
  // The visual editor (#36): on the pages themselves (the engine's positions), framework-free in
  // editor-core, its headless React layer in editor-react (#176: the UI is the website's shadcn registry).
  // Their tests compile with engine-wasm, edu and mindmap.
  "editor-core": {
    name: "@typstream/editor-core",
    layer: 5,
    deps: ["core", "syntax", "engine", "dom"],
    testDeps: ["engine-wasm", "edu", "mindmap", "html-compat"],
  },
  "editor-react": {
    name: "@typstream/editor-react",
    layer: 5,
    deps: ["core", "syntax", "engine", "dom", "editor-core", "react"],
    testDeps: ["engine-wasm", "edu", "mindmap", "html-compat"],
  },
};

// The table must itself respect the layering, or the rules built from it would
// allow what §4.1 forbids.
for (const [dir, pkg] of Object.entries(PACKAGES)) {
  for (const dep of [...pkg.deps, ...(pkg.testDeps ?? [])]) {
    const target = PACKAGES[dep];
    if (!target) throw new Error(`layers.mjs: ${dir} depends on unknown package ${dep}`);
    if (target.layer > pkg.layer)
      throw new Error(`layers.mjs: ${dir} (layer ${pkg.layer}) depends on ${dep} (layer ${target.layer})`);
  }
}
