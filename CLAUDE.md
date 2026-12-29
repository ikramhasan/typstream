# CLAUDE.md

Typstream renders LLM-streamed **Typst** live in the browser, for an AI tool that writes educational documents (worksheets, quizzes, exams). It's planned as a published toolkit (`@typstream/*`), with an editor, website and docs to come later.

## Where things are decided

- **`PLAN.md`** is the design: architecture, decisions and roadmap. Read *Status & decisions* at the top first; then the sections an issue links to. Some sections keep their original design sketch next to an "As built" note. The note wins.
- **GitHub issues** are the work queue (`gh issue list`). Each one names its context, the PLAN sections to read, dependencies, and acceptance criteria. Issues labelled `research` start with an investigation whose findings you post on the issue before building. The pinned roadmap issue [#38](https://github.com/ikramhasan/typstream/issues/38) lists everything in order, and [#1](https://github.com/ikramhasan/typstream/issues/1) holds open product decisions. CI, release and tooling issues: #2–#4.
- When you make or learn a decision that changes the plan, update the *Status & decisions* log in `PLAN.md` in the same PR.

## Layout

```
packages/core     @typstream/core: TextEdit, positions, SourceMap. No dependencies; contracts only.
packages/heal     @typstream/heal: normalizer, recognizer (port of typst-syntax 0.15.1), tail repair, lint, incremental healer.
packages/engine   @typstream/engine: main-thread client (heal → scheduler → worker, watchdog, recycling, last-good), and
                  the worker half (`/server`: protocol server, EngineAdapter, engine-wasm adapter, Layer 3 fixers, Layer 4
                  fallback (block isolation, stable prefix) and the Typst runtime library they insert; `worker.ts`, spawned
                  by `engineWorker()`).
packages/engine-wasm  @typstream/engine-wasm: Typst 0.15.1 as wasm (Rust crate + wasm-bindgen glue): HTML, changed pages (SVG, or drawings for canvases), PDF, UTF-16 diagnostics,
                  and the DOCX export's document model (`src/docx.rs`, read from the laid-out pages), with pictures of
                  what Word can't draw (`src/picture.rs`: typst-svg, and `src/raster/`, typst-render vendored without
                  PDF images, for their PNG).
packages/docx     @typstream/docx: the DOCX writer (OOXML from engine-wasm's model, fonts embedded, fflate); the engine's server
                  loads it on the first `export/docx` (#131). `./clipboard`: the same model as clipboard HTML and text
                  for `copyToClipboard()` (`export/clipboard`), loaded on the first copy. `./static`: the same flow
                  (`src/flow.ts`) as static HTML for a page's server render (`@typstream/node`'s `renderStaticHtml`).
packages/html-compat  @typstream/html-compat: Typst prelude + CSS so HTML export keeps grid, align, shapes, place, … (tests need the engine).
packages/universe @typstream/universe: the Typst Universe packages allowed by default (CeTZ, fletcher, cetz-plot, physica, unify,
                  chemformula, alchemist), vendored tarballs + integrity, as an allowlist plugin. The engine loads packages
                  in `packages/engine/src/server/packages.ts`.
packages/google-fonts  @typstream/google-fonts: any Google Fonts family by name, as a plugin: a font catalogue (catalogue.json,
                  the library's index at a pinned commit; the engine loads families from it in `server/fonts.ts`), the
                  preamble that marks fonts in the HTML target, prompt rules.
packages/edu      @typstream/edu: the Typst vocabulary for teachers' documents (templates, questions, answers and keys, callouts,
                  rubrics, drawings, `ce`), its CSS and prompt catalogue, as a plugin (tests need the engine and native typst).
packages/mindmap  @typstream/mindmap: mind maps, the first render island (#28): a Typst package drawing a map written as a
                  list, its prompt kit, the island's spec, and `./react` (React Flow, loaded lazily). Bindings layer.
packages/mermaid  @typstream/mermaid: Mermaid diagrams drawn by pele (pele.run): ```mermaid blocks, drawn in the worker by a
                  file generator (generator/mermaid.js, pele bundled) into its Typst package, shapes as SVG, labels as Typst text.
packages/dom      @typstream/dom: framework-free renderers. `src/html/`: HTML renderer (string block split, sanitizer, source
                  anchors, word fade-in, caret, theme CSS, Typst's fonts, and the document laid out on pages as the
                  paged view's: `pages.ts`, page breaks, headers and footers, columns, fractional spacing). `src/paged/`: pages painted on canvases from the engine's drawings, SVG for what they can't draw (changed pages, visible first, text layer).
                  `src/mount.ts`: `mountTypstream`, a document on an engine in an element (what the bindings wrap).
                  `src/islands.ts`: render islands, components mounted over Typst markers (PLAN §8.4), in both renderers.
                  `src/export/`: `standaloneHtml`, a downloadable file from an HTML export (theme, CSS, CSP).
packages/react    @typstream/react: <Typstream>, TypstreamProvider, useTypstream(); a thin layer over mountTypstream.
packages/syntax   @typstream/syntax: typst-syntax 0.15.1 as wasm (Rust crate in rust/, wasm-bindgen glue in wasm/): the
                  lossless syntax tree with UTF-16 offsets, for the editor's commands.
packages/editor-core  @typstream/editor-core: the visual editor without a framework (#36): `createEditor` edits a
                  document on the page view's own pages (caret, selection, clicks and keys from the engine's
                  `positions`), commands that turn typing, marks, blocks, tables and components into minimal edits of
                  the source, the plugin contract (Plate-like) and the basic plugins.
packages/editor-react @typstream/editor-react: the editor's headless React layer (#176): `useTypstEditor`,
                  `<TypstEditorProvider>` (the editor in context, Plate-style), `<EditorPages>` and hooks for each tool
                  and button (toolbars composed in JSX with their ⋮ overflow, menus, find, forms, equations, uploads);
                  no markup or CSS. Its UI is apps/website's shadcn registry (components/typst-editor/).
packages/typstream  typstream: the convenience package (<Typstream> with html-compat, the math font and universe's packages; re-exports).
packages/ai       @typstream/ai: typstream with AI SDKs. Generation: an assistant message as a document (`textOf`, `isStreaming`,
                  `textStream`), read structurally, so no `ai` dependency. Streaming edits: `<edit>`s that quote what they
                  replace (`parseEdits`, `findQuote`), applied as they stream by `createEditSession`, and `editPrompt()`.
tools/typst-syntax-oracle   Typst's real parser and lexer compiled to wasm for Node; the ground truth in heal's tests.
tools/compile-oracle        Do healed prefixes compile? heal × engine-wasm over the corpus, then the engine's fixers and fallback;
                            error classes, the prefix compile rate, and final-mode renders of every corpus document.
tools/llm-corpus  Real model output (#24): records Claude streams with edu's prompt kit, measures final-mode compile errors,
                  promotes recordings into corpus/llm.
tools/docx-check  DOCX exports against Typst's PDF (#131): the Latin corpus through @typstream/node, LibreOffice's (or
                  ONLYOFFICE's) lines and page starts compared with the PDF's, pictures pixel by pixel, rules and borders
                  (tools/conformance's modules), Microsoft's Open XML validator (validator/).
tools/conformance The plugin conformance suite (#135): a plugin's examples, its paged view against Typst's PDF (pixels, in a
                  browser), its HTML target against the paged view (lines) and its DOCX export against the PDF (validator, LibreOffice's lines and where they are,
                  pictures, rules, words' colours). edu, mindmap and universe run it from `__tests__/conformance/`
                  (`pnpm test:paged`, `test:docx`); they import it by path (a dependency would make a turbo cycle
                  through the engine's tests). Its own `__tests__/conformance/` is Typst's elements without a plugin.
tools/browser-suites  Corpus-wide browser suites (#19): final-render equivalence, flicker, accessibility (axe), preview vs PDF
                    (#118), and visual regression against baselines rendered in Playwright's Docker image.
tools/repo        Repo tooling: package layer table (layers.mjs), layering check, shared tsup and api-extractor configs,
                  coverage (coverage.mjs: the README's badges).
corpus/           @typstream/corpus (private): shared test documents (edu/, adversarial/, llm/, islands/), meta.json, stream replay.
apps/playground   Dev playground (Vite + React): replay streams, inspect healing and the engine's raw output, record corpus cases.
examples/         node-validate (@typstream/node fix loop), nextjs-ai-sdk (useChat → <Typstream>, Next.js App Router),
                  strict-csp (both targets under a strict Content-Security-Policy, checked in three browsers),
                  vite-react and vanilla (a worksheet streamed with typstream's <Typstream> and with mountTypstream in
                  Vite production builds, both targets and a PDF download, checked in three browsers).
spikes/phase0     Throwaway Phase 0 experiments: browser harness (harness/) and custom Typst wasm engine (custom-engine/).
                  Port code out of here into packages/; don't import from spikes.
spikes/docx       #118's DOCX research (Python): the same document as Typst and DOCX under the Word-compatible profile,
                  rendered by typst, LibreOffice and ONLYOFFICE, lines and pages compared; Microsoft's validator.
apps/website      The website (#32, #33): landing page and docs (Next.js + Fumadocs). content/docs/ holds every page as MDX,
                  the user-facing guides included (security, writing a plugin); llms.txt and a Markdown twin of each page.
                  And the editor's shadcn registry (#176): components/typst-editor/ (the UI on editor-react's hooks),
                  registry.json, served at /r/<item>.json.
PLAN.md           Design and roadmap.
```

Planned packages and their dependency layers are in PLAN.md §4.1. Rules: `core` has no dependencies; nothing below the bindings layer imports React; protocol and plugin types live in `core`. `pnpm check:layers` enforces them from the table in `tools/repo/layers.mjs`: a package may import only the packages in its row's `deps` (the §4.1 "Deps" column). Apps (`apps/*`) may import any package; packages never import apps.

## Setup and commands

Toolchain:
- Node ≥ 20 (developed on 25).
- pnpm 12.
- For the oracle and engine: Rust ≥ 1.92 (Typst 0.15.1 needs it), the `wasm32-unknown-unknown` target, and `wasm-bindgen-cli` at **exactly** the `wasm-bindgen` version in the crate's `Cargo.lock` (currently 0.2.129).
- `binaryen` (`wasm-opt`) for the engine.
- Python 3 for the engine's build, which converts typst-assets' CFF base fonts to TrueType outlines (`scripts/otf2ttf.py`,
  with fontTools' pure-Python wheel that `build.sh` downloads at a pinned version).
- The native `typst` CLI **0.15.1** on `PATH` for engine-wasm's tests (they compare output with it).

```bash
pnpm install
pnpm oracle            # build tools/typst-syntax-oracle (needed before heal's tests run)
pnpm build             # turbo: all packages
pnpm test              # turbo: all packages
pnpm check-types
pnpm check             # Biome lint + format check (pnpm fix to apply)
pnpm check:layers      # package layering (dependency-cruiser) + package.json deps + changesets fixed group + publish fields
pnpm check:api         # public API must match packages/*/api/*.api.md; pnpm api:update to accept a change
pnpm check:api-docs    # every @public/@beta export and member has TSDoc, and each export is on its website reference page
pnpm check:packages    # publint + @arethetypeswrong/cli on the built packages
pnpm changeset         # describe a change to a published package
pnpm corpus:validate   # native `typst` 0.15.1 compile of every corpus entry (needs typst on PATH or TYPST=)
pnpm coverage          # line and branch coverage of the TypeScript packages, Node and Chromium tests (tools/repo/coverage.mjs)
```

In `packages/engine-wasm` (Rust build, ~3 min cold):
- `pnpm build`: `build.sh` → `dist/` (glue, `.d.ts`, `wasm-opt -Oz` wasm and its URL for bundlers (`wasm.js`: the engine's worker
  compiles it itself, to post the module to the workers after it), Typst's 17 bundled faces from typst-assets, the CFF ones converted to TrueType outlines (output SHA-256 pinned, #118): 5 base fonts and 12 lazy `extraFonts`, the same files `@typstream/node` serves (#128), and the lazily loaded script fonts, downloaded from notofonts at a pinned commit and SHA-256 checked, with their `FontInfo` registry written by `scripts/fonts.mjs`). It skips the build when `dist/` came from the same inputs (`FORCE=1` rebuilds). The root `pnpm test` / `pnpm check-types` (turbo) build it first; run inside the package, `pnpm test` uses the existing `dist/`.
- `pnpm size`: wasm budget, 6.38 MB brotli (HTML, SVG and PDF in one build since #18, the DOCX model and its font subsets).
- Native tools in `examples/` (`cargo run --release --example …`, the font store is thread-local, so they compile on
  the calling thread): `frames` dumps a document's laid-out frames (items, positions, tags), `docx_model` writes its
  DOCX model, fonts and PDF. Both take `--packages DIR` (laid out as `--package-path`) and `--input k=v`.
- It isn't a tsup package: `dist/` is wasm-bindgen's output, and its API report reads `dist/engine.d.ts`, whose types are written in `src/lib.rs`. Only CI's `Engine (wasm, html-compat, edu)` job runs its own checks; the other jobs pass `--filter=!@typstream/engine-wasm`, but `@typstream/engine` depends on it, so turbo still builds it there. Every job restores `dist/` with `.github/actions/engine-wasm` (cached on the inputs `build.sh` hashes; it builds with Rust on a miss), and `build.sh` then has nothing to do.

In `packages/engine`:
- `pnpm test`: the `node` vitest project (client against a fake worker; server and protocol conformance against engine-wasm in-process). Needs engine-wasm's `dist/`.
- `pnpm test:browser`: the `browser` project, the real worker in Chromium, Firefox and WebKit (vitest browser mode, Playwright). `BROWSERS=chromium` runs one.
- `pnpm size`: main thread ≤ 10.5 KB, worker JS ≤ 40 KB, `@typstream/engine/websocket` and `@typstream/engine/images` ≤ 1.5 KB gzipped each, `@typstream/engine/prefetch` ≤ 3 KB, the DOCX writer the worker `import()`s ≤ 16.5 KB, and the clipboard writer (`@typstream/docx/clipboard`) ≤ 5.9 KB.
- Every compile follows the layout profile (#129): the server puts `LAYOUT_PROFILE` (`src/server/profile.ts`) before
  every compile's and export's preamble (constant 1.3em pitch, ragged right, no hyphenation, unbreakable table rows),
  so a DOCX can match the pages; heal's `layout-profile` lint removes what would beat it. In HTML compiles it changes
  nothing itself, but html-compat reads the styles it sets, so the HTML target is laid out as the pages are.
- A document with a line `// layout: free` among its opening comments (core's `isFreeLayout`: posters, newspapers) gets no
  profile, and heal's `layout-profile` rule is off. Its DOCX is another model: `fixed.rs` (text boxes, pictures, shapes
  at their places) and docx's `fixed.ts`. `layout.rs` has the checks `validate({ layout: true })` reports.
- Five API reports: `api/engine.api.md` (main entry), `api/engine-server.api.md` (`@typstream/engine/server`), `api/engine-websocket.api.md` (`@typstream/engine/websocket`, `fromWebSocket`, the transport to a remote engine), `api/engine-images.api.md` (`@typstream/engine/images`, `fetchImages`) and `api/engine-prefetch.api.md` (`@typstream/engine/prefetch`, `prefetchEngine`, the default worker's files downloaded without starting it).

In `packages/html-compat`:
- Edit `typst/html-compat.typ` / `css/html-compat.css`, then `pnpm embed` to regenerate `src/assets.generated.ts` (a test checks it).
- Its tests compile with engine-wasm (a `testDeps` entry in `tools/repo/layers.mjs`) and compare with native `typst` + pdf.js, so they run in CI's `Engine (wasm, html-compat, edu)` job, not the general test job.

In `packages/universe`:
- `vendor/` holds the `.tar.gz` files exactly as packages.typst.org serves them (committed). `integrity` is the SHA-256 of the *uncompressed* tar, because servers often send `.gz` with `Content-Encoding: gzip`.
- `node scripts/vendor.mjs name:version` adds one and prints its integrity; `--check` compares every tarball with upstream (network). The tests check the hashes and that every package a vendored one imports is vendored too.
- The engine's Node tests and html-compat's matrix mount these packages; html-compat's native `typst` runs get them through `--package-path` (no network).

In `packages/google-fonts`:
- `node scripts/catalogue.mjs [<commit>]` rewrites `catalogue.json` from github.com/google/fonts (the commit it names, or
  another: one API call for the tree, then each family's METADATA.pb). Files over 20 MB, which jsDelivr won't serve, are
  left out.
- Its tests compile the preamble with engine-wasm (a `testDeps` entry). The engine's catalogue tests
  (`packages/engine/__tests__/font-catalogues.test.ts`) serve engine-wasm's script fonts as a catalogue, and dom's
  browser tests (`__tests__/browser/fonts.test.ts`) do too, on a worker with the base fonts only.

In `packages/edu`:
- One code path for both targets: edu's Typst has no HTML branches, html-compat (a dependency) makes its HTML look
  like its pages.
- Edit `typst/*.typ`, `css/edu.css` or `examples/*.typ`, then `pnpm embed` to regenerate `src/assets.generated.ts` (the files, CSS, the prompt catalogue from the `///` doc comments of the names `lib.typ` imports, and the examples; a test checks it). Every public function needs a doc comment with an `example` block.
- Answers must produce no output unless `sys.inputs.showAnswers` is `"true"`; every parameter needs a default and must accept what a stream cut leaves (`(2` is the number 2, `5em` arrives as `5`). Its tests compile with engine-wasm and native `typst`, so they run in CI's `Engine (wasm, html-compat, edu)` job; the compile oracle streams `examples/`.
- Every catalogue example, template and example, answers hidden and shown, is in the conformance suite (`pnpm test:paged`,
  `test:docx`): a component must come out of a DOCX export as it is on the page. A blank's line sits where Word draws
  an underline (`_underline`, 0.078em below the baseline), on a text line (`#sym.wj` before a box alone in a cell).

In `packages/mindmap`:
- Edit `typst/*.typ` or `examples/*.typ`, then `pnpm embed` to regenerate `src/assets.generated.ts` (files, catalogue from
  the `///` doc comments, examples) and `src/react/xyflow-css.generated.ts` (React Flow's CSS; a test checks both).
- `pnpm test`: the Typst package through engine-wasm and native `typst` (both targets, every healed stream prefix of the
  examples), the data's checks, the layout. `pnpm test:browser`: the island in `<Typstream>` on the real worker in
  Chromium, Firefox and WebKit, in both targets. `pnpm size`: plugin ≤ 10 KB, React entry ≤ 1 KB, the lazy React Flow
  chunk ≤ 66 KB.
- The marker (`typst/island.typ`) is the island contract other plugins copy (`apps/website/content/docs/guides/islands.mdx`).
- On pages, islands are DOM over the canvas (dom's paged view, a `.typstream-islands` layer per page), so the canvas,
  print, exports and the pixel suites (`test:paged`, browser-suites' `pdf-raster`) keep the Typst drawing.

In `packages/mermaid`:
- Edit `typst/*.typ` or `examples/*.typ`, then `pnpm embed` (a test checks `src/assets.generated.ts`). `pnpm widths`
  rewrites `src/widths.generated.ts` (Libertinus Serif's advance widths, pele's measurer) from typst-assets in Cargo's
  registry.
- `pnpm build` writes `generator/mermaid.js` (the worker module, pele bundled, outside `dist/` so
  `new URL("../generator/mermaid.js", import.meta.url)` works from `src/` and `dist/`); its tests load it, so turbo builds
  the package first. `pnpm test`: the generator's parts, documents through the engine and engine-wasm (every healed
  stream prefix). `pnpm test:paged`, `test:docx`: the conformance suite. `pnpm size`: plugin ≤ 6 KB, generator ≤ 285 KB.
- Typst can't run JavaScript: the generator writes an index of drawings (by the block's text, whitespace collapsed,
  which `lib.typ` computes alike) and an SVG per drawing; the preamble's show rule reads them. Labels are Typst text.

In `packages/dom`:
- `pnpm test`: node tests (the HTML block splitter, paged helpers). `pnpm test:browser`: the renderers in Chromium, Firefox and WebKit, fed by the real engine worker with html-compat and corpus documents (needs engine-wasm's `dist/`). `BROWSERS=chromium` runs one.
- `pnpm size`: HTML renderer ≤ 23.3 KB gzipped (with its CSS), paged renderer ≤ 7.2 KB, standalone HTML export ≤ 2 KB.
- Its API report needs DOM types, so its `api-extractor.json` overrides the shared compiler settings.

In `packages/react`:
- `pnpm test`: Node tests (provider merging, the shared engine's lifetime). `pnpm test:browser`: `<Typstream>` with React Testing Library against the real engine worker in Chromium, Firefox and WebKit (StrictMode, lazy opening, worker cleanup). `BROWSERS=chromium` runs one. Needs engine-wasm's `dist/`.
- `pnpm size`: ≤ 36 KB gzipped including `@typstream/dom` (React and the engine external).
- Its bundle starts with `"use client"` (tsup banner), as does `typstream`'s, for Next.js's App Router.

In `packages/syntax`: `pnpm build` runs `build.sh` (the crate to `wasm/`, skipped when `wasm/.inputs` matches, then
tsup; Rust, the wasm target, wasm-bindgen-cli at Cargo.lock's version and wasm-opt, as engine-wasm). CI restores
`wasm/` with `.github/actions/syntax`. A fresh worktree can copy `wasm/` from another whose `.inputs` match.

In `packages/editor-core` and `packages/editor-react` (#36):
- The editor edits on the pages: a document opened with `positions: true` gets, with each paged artifact, where every
  glyph cluster and element of the source is on each page (engine-wasm's `src/positions.rs`; `cargo run --release
  --example positions -- doc.typ` dumps them). editor-core's `Layout` answers caret, clicks and arrow keys from them;
  commands read `@typstream/syntax`'s tree. Never show the teacher Typst: typed text is escaped (`escapeMarkup`), and
  a construct only partly selected keeps its delimiters.
- `pnpm test`: the commands against Typst's parser (`__tests__/support.ts` marks a state with `‸` or `«…»` and checks
  the result parses). `pnpm test:browser`: the view, and editor-react's hooks under a bare UI, on the real worker in
  Chromium, Firefox and WebKit (Playwright clicks and keys). `pnpm size`: editor-core ≤ 48 KB, editor-react ≤ 25.5 KB
  gzipped.
- The UI is the website's shadcn registry (#176, Base UI styles): `apps/website/components/typst-editor/*.tsx`, one
  item each in `apps/website/registry.json` (`node scripts/registry.mjs` → `public/r/`, ignored; items name each other
  by production's URL, rebased with `REGISTRY_URL`/`SITE_URL`), each with a page in
  `apps/website/content/docs/editor/components/` (`<EditorPreview>` around a ```typst block is a live editor).
  `examples/nextjs-ai-sdk` installs it (`pnpm registry:sync`: the registry built and served locally, `shadcn add`; its
  existing `components/ui` kept) and commits the copies; `registry:check` (CI's lint job) fails when they differ from
  the source, so change the source, then sync. #156's browser tests run against the copies there (`pnpm test:browser`
  in the example; screenshots to `__tests__/browser/screenshots/`). The editor's logic belongs in editor-react's hooks,
  not in the registry's markup. The UI is composed in JSX, as Plate's: pieces read the editor from context
  (`useEditorRef`, `useEditorSelector` so a key doesn't render the whole toolbar), toolbars are `<ToolbarGroup>`s of
  button components (the fixed one Word's ribbon: `<ToolbarTab>`s of groups, two rows in a `<ToolbarStack>`, `large`
  buttons), and `<TypstEditor>` takes only the document's options; add a feature as a piece or a button, not
  as a prop. The chrome marks itself with `data-typst-editor-*` (`chromeProps` on every popup);
  what the pages need (zoom, find's highlights) is editor-core's CSS on `data-typstream-*` attributes.
- Where Typst lays out nothing beside the caret (a paragraph's last space, an empty paragraph, item or cell) the view
  compiles a non-breaking space there (`caretAnchor`), never written to the source: the engine's text then differs
  from `view.state.text` by it. Tests wait for `view.laidOut`, not for `artifactInput` to equal the text, and layout
  offsets after the caret are one on.
- Keys are plugins' keymaps, by priority; the editor's own are `keysPlugin` (-100). Bind a key in a plugin and return
  `null` where it doesn't apply, so the key falls through; don't add keys to the view.
- `pnpm --filter @typstream/playground dev`, then http://localhost:5173/editor.html: the registry's `<TypstEditor>`
  (`@/` aliases apps/website, Tailwind for it) with edu on the worker, the source beside it, and key-to-pages timings;
  `window.typstreamEditor` has the view and document.
- A plugin's components for the editor are plain data in its `editor` facet (`EditorComponentSpec`: a template with
  `{{cursor}}`, form fields); edu's are `eduComponents`. A new one's icon must be one
  `apps/website/components/typst-editor/icons.tsx` draws (the website's `scripts/check-registry.mjs` checks).

In `packages/ai`: `pnpm test` runs the helpers through AI SDK 7 itself (a devDependency): recorded `corpus/llm` streams
sent as UI message streams, read back by `readUIMessageStream`, `DefaultChatTransport` and a `Chat`, including `stop()`
and a failed stream (a text part stays `"streaming"` then; only the chat's status changes), and the edit session over
recorded documents and the recorded edit answers in `corpus/edits`. `pnpm size`: ≤ 5.2 KB gzipped (heal and core
external). Change the edit prompt's rules (`editPromptRules`) only with a new measured `record-edits.mjs` run.

In `examples/vite-react` and `examples/vanilla`: `pnpm test` (`smoke.mjs`) builds the app, serves it with `vite preview`
and replays a worksheet as HTML and as pages, then downloads its PDF, failing on any console error, in Chromium,
Firefox and WebKit (`BROWSERS=` picks some). Build the packages first (`pnpm turbo run build
--filter=@typstream/example-vite-react^...`). CI runs both, with strict-csp, in each browser's `Engine (<browser>)` job.

In `examples/strict-csp`: `pnpm test` builds the pages (a worksheet in both targets, and a mind map island in both), serves them with the policy in `csp.mjs` and fails on any CSP violation or console error in Chromium, Firefox and WebKit (`BROWSERS=` picks some). Build the packages first (`pnpm turbo run build --filter=@typstream/example-strict-csp^...`). CI runs it in each browser's `Engine (<browser>)` job. Hostile documents go in `corpus/adversarial/hostile-*.typ` (category `hostile-…`); the engine's and the browser suites' `security.test.ts` run them all.

In `examples/nextjs-ai-sdk`: deployed at https://typstream-ai-sdk.vercel.app with no `ANTHROPIC_API_KEY`, so when the server has none (`GET /api/chat`), the page asks for the visitor's key in a dialog, keeps it in memory only and sends it in a header (`app/api/chat/key.ts`); the smoke test declines it ("Replay a sample"). `pnpm test` builds the app (Turbopack) and streams an answer into `<Typstream>` in Chromium (pages), then a follow-up's answer (HTML: the document again, changed), then the first answer's Edit button opening `<TypstEditor>` (the registry's, installed into `components/typst-editor/`) and typing into it (Done shows the edit in the page view), failing on any error frame. A follow-up gets a whole new document: the route sends the chat as `useChat` posted it, with the same instructions every request, and must never rewrite an earlier message (Anthropic rejects a request whose content before an answer's thinking changed: "Invalid `signature` in `thinking` block"). `/worksheet` is a page rendered on the server (`renderStaticHtml`: its title, description and text in the HTML a crawler gets, `<Typstream staticHtml>` replacing it with the live document); the smoke test checks both. The route prompts with edu's kit (with universe, google-fonts, mindmap and mermaid) and the page renders with their plugins (mind maps as islands; Mermaid diagrams drawn by the worker, which loads mermaid's generator module as a Turbopack asset); the UI is shadcn/ui (AI Elements, Base UI, Tailwind 4) in `components/ui/`, added with the shadcn CLI. Without `ANTHROPIC_API_KEY` the route replays a worksheet (or, for a follow-up, the worksheet revised) that compiles at every prefix (a kit recording doesn't, and the test fails on any error frame); a key in `.env.local` reaches `next start` too, so run the test with `ANTHROPIC_API_KEY=` to keep it offline. Build the packages first (`pnpm turbo run build --filter=@typstream/example-nextjs-ai-sdk^...`). CI runs it in the `Engine (chromium)` job. `pnpm test:browser` (vitest browser mode, its own `vitest.config.ts` aliasing the packages' sources) runs #156's editor tests against the registry's copies in Chromium, Firefox and WebKit, in each `Engine (<browser>)` job.

In `packages/heal`:
- `pnpm test:long`: 20,000-run property campaign (minutes).
- `pnpm bench`: vitest benchmarks.
- `node scripts/perf.mjs`: asserts the latency budgets; run `pnpm build` first. `PERF_TOLERANCE=3` (what CI uses) fails only above 3× budget.
- `pnpm size`: bundle budget, 16.6 KB gzipped.
- `pnpm mutate`: Stryker mutation testing of `src/` (~1.5–2 h on 6 cores). `STRYKER_INCREMENTAL=1` retests only what changed since the last run, but it reuses static mutants' (module-level constants) results whatever changed, so record scores from full runs. It fails below an 80% score; the first full run scored 80.59% (2026-10-26). It runs the suite without the corpus tests and with few, seeded property runs (`vitest.mutation.config.ts`, the `mutate` script's env). `node scripts/mutation-report.mjs --survivors` lists what survived. Equivalent mutants and known survivors are triaged on #6.

LLM corpus (`tools/llm-corpus`, README there): `node src/record.mjs --variant kit --label <name>` streams the 29 requests
from Haiku and Sonnet (needs an Anthropic key; ~$0.85 a run), `node src/measure.mjs <label>...` reports final-mode error
rates and classes, `node src/promote.mjs <label>` copies recordings into `corpus/llm`, then `pnpm corpus:validate llm/
--write-pages` (restore the other sets' `meta.json`, which it reformats, or `pnpm fix`). Change the prompt kit's rules
(`packages/edu/src/prompt.ts`, `eduPromptRules`) only with a new measured run under a new label. `corpus/llm` is opt-in
(`loadCorpus({ sets: ALL_SETS })`): its documents name the plugins they compile with (`meta.plugins`). Edit requests
(#34): `node src/record-edits.mjs --variant edit-quote|edit-selection --label <name>` (~$0.35 a run),
`node src/measure-edits.mjs <label>...`, `node src/promote-edits.mjs <label>...` into `corpus/edits` (answers, not
documents; `loadEditAnswers()`).

Plugin conformance (`tools/conformance`, README there, #135): in edu, mindmap and universe, `pnpm test:paged` runs
their examples' pages against the PDF, and their HTML target's lines against the pages', in Chromium (`BROWSERS=` for
others), `pnpm test:docx` their DOCX exports against
the PDF in LibreOffice (needs `@typstream/node` built, poppler, and the validator where built; `TYPSTREAM_DOCX_ENGINE=
onlyoffice` for ONLYOFFICE). CI runs the paged half in the `Engine (chromium)` job and the DOCX half in the DOCX job.
A plugin component Word can't draw the same fails there: change the component (#130), not the suite.

DOCX checks (`tools/docx-check`, README there): `node tools/docx-check/check.mjs [filter…]` exports the Latin corpus and
compares LibreOffice's layout with the PDF (`--scripts`: the Arabic, Bengali, Devanagari and Chinese documents instead,
#134; `--designed`: the free layouts of `corpus/designed`); `--validate <dll>` adds Microsoft's validator (`dotnet publish
tools/docx-check/validator -c Release -o tools/docx-check/validator/out`), `--onlyoffice` uses ONLYOFFICE in Docker,
`--native` takes the model from engine-wasm's native example (no wasm build), `--pages` (macOS, local only) lays them
out in Apple's Pages through AppleScript, the engine's fonts installed in `~/Library/Fonts` for the run (Pages ignores
embedded ones), `--google-docs` (local only, the Composio
CLI with Google Drive) lays them out in Google Docs and fails on text over pictures or pictures missing (its lines
and pages are only reported; ~3 requests a document, a Drive folder `typstream-docx-check` and
`$TMPDIR/typstream-docx-check/google-docs` to delete afterwards). CI runs it with the validator and
line floors (99% on documents without equations or pictures, 95% on those with equations, each of which must come out
whole, #132, 92% on those with pictures) and a picture floor (95% of pictures within the PDF raster suite's tolerance,
pixel by pixel, #133), and the other scripts with floors of their own; nightly runs ONLYOFFICE. The Latin run also passes
`--ink` (rules, borders and shading where Typst draws them), `--positions` (every line within 3 pt of Typst's) and
`--colours` (every word's paper and ink in Typst's colours); an equation LibreOffice draws with an operand missing
("¿") always fails.

Compile oracle (`tools/compile-oracle`, needs the built engine): `pnpm turbo run test --filter=@typstream/compile-oracle`; `pnpm --filter @typstream/compile-oracle report` for the full measurement (minutes).

CI (`.github/workflows/ci.yml`) runs the same commands on every PR, building the oracle through `.github/actions/oracle` and engine-wasm through `.github/actions/engine-wasm` (both cached on the crate's inputs) and installing through `.github/actions/pnpm` (the store cached once per lockfile), plus the browser tests and the visual suite, one job per browser, inside Playwright's Docker image (`node tools/repo/playwright-docker.mjs <command>`; no `playwright install --with-deps`, whose Ubuntu mirror has stalled jobs for 10+ minutes). **A PR's CI should finish in about 5 minutes**: split a job that outgrows that across parallel jobs (heal's every-prefix corpus suite is four test files, `corpus-prefixes-<n>.test.ts`, so vitest runs them on separate workers), and move what can't be split to `nightly.yml`. Nightly runs `test:long`, heal's `pnpm mutate` (score in the job summary, HTML report as an artifact) and the corpus-wide browser suites; `gh workflow run nightly.yml --ref <branch> -f only=browser-suites` (or `heal-properties`, `heal-mutation`) runs one group on a branch. `coverage.yml` runs after every push to main: `tools/repo/coverage.mjs` (Node tests on the runner, browser projects in Playwright's image, merged per package through vitest blob reports), the table in the job summary, and the README's badges as shields.io endpoint JSON force-pushed to the `badges` branch. The repository's caches share 10 GB, evicted least recently used first: caches are saved from `main` only (PRs read them) and keyed so a run that changes nothing saves nothing.

Deploys (`.github/workflows/deploy.yml`): the website (`apps/website`, https://typstream.vercel.app) and `examples/nextjs-ai-sdk` (https://typstream-ai-sdk.vercel.app) are two Vercel projects in the `ikramhasans-projects` team, not connected to the repository (each app's `vercel.json` also turns Git deployments off): every PR gets previews of both (a comment lists them; the website's preview links to that PR's example), and pushes to `main` deploy production. Both are built on the runner and uploaded prebuilt (`.github/actions/vercel-deploy`: `vercel pull`, `vercel build`, `vercel deploy --prebuilt`), since Vercel's build machines can't build engine-wasm. Needs the `VERCEL_TOKEN` secret; fork PRs get no previews. Project settings (root directory, Node, the website's production `SITE_URL`) live in Vercel: `vercel project inspect <name> --scope ikramhasans-projects`; add variables with `vercel env add … --no-sensitive` (sensitive ones pull as `[SENSITIVE]` and break the build).

Releases (`.github/workflows/release.yml`, PLAN §10.4 "As built (#4)"): changesets/action v2 (the one for
@changesets/cli 3; v1 can't read its output) on every push to `main` opens the "chore: version packages" PR from
pending changesets; merging it builds and packs the packages, publishes the new versions to npm through trusted
publishing (OIDC, no token; only the publish job has `id-token: write`), tags them, makes a GitHub release per
package, and fails if a version came out without provenance. Never merge that PR or publish without the maintainer's
go-ahead. Every package is published: `check:layers` requires MIT, no `private`, `publishConfig { access: public,
provenance: true }`, `repository.directory`, a README and a copy of the root `LICENSE`. Code a package bundles from
elsewhere ships its notices: engine-wasm's build writes `dist/THIRD-PARTY-NOTICES.txt` (`scripts/notices.mjs`, from
`cargo metadata`; a crate with no license file and a license other than MIT, 0BSD or Apache-2.0 fails the build until
`licenses/` has its text), and mermaid's and mindmap's `THIRD-PARTY-NOTICES.txt` and universe's `NOTICE` are checked by
their tests. The website's `pnpm test` also runs `scripts/check-compat.mjs`: the compatibility page must state the
versions and size budgets the repo enforces, so a budget change updates that page too.

Adding a package: copy `packages/core` and rename. Its `tsconfig.json`, `tsup.config.ts` and `api-extractor.json` only extend the shared configs (`tsconfig.base.json`, `tools/repo/`), and `@typstream/*` resolves to `packages/*/src` through a wildcard path. Then add its row to `tools/repo/layers.mjs`, and add it to the `fixed` group in `.changeset/config.json` if the row says `fixed`. Delete the copied `api/core.api.md` but keep `api/` (api-extractor won't create it), then `pnpm api:update` writes the new package's report.

In `tools/browser-suites` (PLAN.md §11.4, #19; details in its README):
- `pnpm test:browser`: equivalence (every corpus document streamed vs one-shot, both targets, artifacts and DOM), flicker
  (replays with MutationObservers: settled HTML blocks and pages stay) and accessibility (axe-core, both targets, light and
  dark) through `mountTypstream` on the real worker, in Chromium, Firefox and WebKit. `BROWSERS=chromium` runs one. Needs
  engine-wasm's `dist/`. The adversarial set's equivalence runs in Chromium only (engine and watchdog, ~10 min); the
  other browsers take ~5–8 min (WebKit ~45 min on CI). Too slow for PRs: the nightly workflow runs one job per browser.
- `pnpm test:pdf` (also part of `test:browser`): every edu page as the document panel paints it (`fit-width` layout,
  device pixel ratio 2) against pdf.js's raster of `exportPdf()`, in the same browser; no baselines. CI runs it on PRs
  in the `Engine (chromium)` job. The `reflow` layout lays pages out again at the panel's width, so it can't equal the
  PDF.
- `pnpm test:visual`: screenshots against `__tests__/__screenshots__/<browser>/`, run inside Playwright's Docker image
  (`scripts/visual.mjs`; needs Docker) so baselines don't depend on the machine. `pnpm visual:update` accepts changes;
  commit the PNGs it writes (stored as palette PNGs). Engine, renderer, html-compat or CSS changes that alter output need
  it, as does a `playwright` upgrade (new image).

In `apps/website` (PLAN.md §10.5, #32, #33):
- `pnpm --filter @typstream/website dev` (http://localhost:3000), `build` (with the editor's registry, `registry`
  alone), `test` (scripts/check-docs.mjs: titles, descriptions, `meta.json` navigation, and every `/docs/…` link and
  `#anchor`; scripts/check-compat.mjs: the compatibility page against the repo's versions and size budgets;
  scripts/check-registry.mjs: every registry item has its files and a page, names the `@typstream/editor-react`
  minor its hooks are in (`@^0.2.0`: the package's, or the next where a changeset releases it), every icon a plugin
  names is drawn),
  `check-types`. Needs the packages built
  (turbo's `^build`) and engine-wasm's `dist/` for the live examples.
- Pages are `content/docs/**/*.mdx`, listed in each folder's `meta.json`. `title` and `description` are required: the
  description is the page's summary in llms.txt. Write Typst fences as ```typst (Shiki has no `typ` alias).
- **Agent-readable docs**: `/llms.txt` (an index linking every page's Markdown), `/llms-full.txt`, and every page as
  Markdown at `/docs/<page>.md` or with `Accept: text/markdown` (`proxy.ts`). The Markdown is the processed MDX
  (`source.config.ts`): `<HealPlayground>` is dropped, `<TypstPreview>` keeps only its code block. Set `SITE_URL` in
  deployments so llms.txt links are absolute.
- **Generated reference**: `<auto-type-table path="packages/…/src/file.ts" name="Type" />` (path from the repo root, the
  file that declares the type) renders the type's TSDoc, as a Markdown table in the `.md` version too.
  `scripts/generate.mjs` writes `content/docs/reference/edu/vocabulary.mdx` (gitignored) from edu's `eduCatalogue`
  before `dev`/`build`; a new edu function must be added to its `GROUPS`.
- **Live examples** render through the real engine: `<TypstPreview edu answers target="paged">` around a ```typst block,
  and the landing page replays `corpus/llm` recordings (`kit-v4-sonnet-*`) into `<Typstream>`. So a docs example that
  stops compiling shows on the page.

In `apps/playground` (PLAN.md §10.5, #31):
- `pnpm --filter playground dev`: Vite dev server on http://localhost:5173. `@typstream/*` resolves to `packages/*/src` (see `vite.config.ts`), so heal and engine edits hot-reload. The exception is engine-wasm: build its `dist/` once (`pnpm --filter @typstream/engine-wasm build`) before rendering works.
- Load a corpus entry, paste a document or `.stream.jsonl`, or open one from disk. Scrub by chunk, token or character (arrows, Shift for 10, Home/End, Space plays at the recorded timing). The panes show raw input vs healed source with patches, open frames, the settled boundary, lint findings and syntax errors; the inspector has per-step and whole-stream push timings against the §1 budget.
- The URL hash holds the whole state (source, seed, split, step, options), so a link reproduces a case. "Save as corpus case" downloads `.typ` + `.stream.jsonl` and shows the `meta.json` entry to add.
- The dev and preview servers send COOP/COEP headers: without cross-origin isolation browsers round `performance.now()` to 0.1 ms, too coarse for heal's timings. The first profile after a load includes JIT warm-up; use "re-run".
- The render pane spawns the real engine worker (`engineWorker()`, one per page) on first use. Its default mode, **`<Typstream>`**, is `@typstream/react`'s component as an app uses it: fed the raw input of each step with `isStreaming` until final mode, on its own document, with word fade-in and the caret; its status line reports what it rendered (blocks or pages, ms). The **Raw engine** mode `set()`s the healed source of each step into another document and shows the last good artifact exactly as the engine sent it, with no `@typstream/dom` in between: HTML in a sandboxed iframe (scripts off), pages as SVG `<img>`s, or the raw markup. The **DOM renderer** mode shows that same document through `@typstream/dom` (`createHtmlRenderer`, `createPagedView`), so switching between the three tells a bindings bug from a renderer bug from engine output. The engine's scheduler paces compiles, so playback doesn't flood it. Toggles: target (HTML / paged), html-compat (its preamble and files on the document, its CSS on the HTML and the renderer's sanitizer allowances), mode (`Off` spawns no worker). The inspector adds the shown document's status and fallback, worker-side compile timings, engine diagnostics and engine events; with `<Typstream>` its re-heal row checks that the component's own healing equals the healed pane. `render` (`engine`, `dom`, `off`; default `<Typstream>`), `target` and `compat` are in the URL hash.
- `pnpm --filter playground build` (static `dist/`), `test`, `check-types`.

Spikes (reference only):
- Custom engine: `spikes/phase0/custom-engine/build.sh <variant>`.
- Browser harness: `cd spikes/phase0/harness && npm i && node build.mjs && node run.mjs [filters]`. It needs Playwright's Chromium, Firefox and WebKit.

## Conventions

- **Typst is pinned to 0.15.1** everywhere: oracle, engine crate, recognizer port. Upgrading is a deliberate task: update all three and re-run the long property tests.
- **Offsets in JS APIs are UTF-16 indices** (JS string indices). Rust/Typst spans are UTF-8 bytes; convert at the wasm boundary.
- TypeScript strict, ESM, `verbatimModuleSyntax`. Biome formats (line width 120). Match the surrounding code's comment density: explain *why*, cite parser.rs/lexer.rs functions when porting.
- **Test against real Typst, not expectations of it.** Heal's tests check outputs with the oracle (`__tests__/support/oracle.ts`): parse errors, the parse tree's token modes (`tokenModes`), and Typst's own lexer run alone (`lexTokens`; build.rs copies its source out of the pinned typst-syntax crate). Engine work should add a compile oracle the same way.
- New test documents go in `corpus/` with a `meta.json` entry, and `pnpm corpus:validate` must pass (see `corpus/README.md`). Heal's tests run every corpus document.
- Property tests build documents from **complete** constructs (`__tests__/support/generators.ts`) and derive truncation from the streaming cut. Every bug fix adds a row to `constructs.test.ts` or a case to the generators.
- Healing invariants must keep holding (PLAN.md §5.4): healed prefixes parse; settled text is untouched; healing is idempotent; valid documents come back unchanged; incremental, chunked and edited results equal stateless healing.
- Performance budgets in PLAN.md §1 and §11.5–11.6 are enforced by scripts. Don't regress them silently.
- **Public API is reviewed through the API reports** (`packages/*/api/*.api.md`). Exports without a release tag are `@public`. Tag unstable ones `@beta`, and things exported only for other typstream packages or for heal's own plumbing `@internal`. Commit the updated report with any API change. Everything not `@internal` needs a TSDoc summary (api-extractor's rule: at least 10 characters), its members included, and each export a mention in code on `apps/website/content/docs/reference/<package>.mdx` (a code span or an `<auto-type-table>`); `pnpm check:api-docs` checks both from the reports.

## Gotchas

- **The file-writing tool may decode `\uXXXX` escapes in source into literal (often invisible) characters** (U+2028, U+200B, combining marks). Write such escapes from a script, or scan afterwards: categories Zl, Zp, Cf, Mn, Cs, Cc in `.ts` files should be zero.
- pnpm 12 blocks install scripts unless listed in `allowBuilds` in `pnpm-workspace.yaml` (esbuild is).
- The oracle's `pkg/` needs a `{"type":"commonjs"}` `package.json` (its build script writes it), because the repo root is ESM.
- Typst's memoization cache grows with every compile unless the engine calls `comemo::evict(2)` **after every compile** (Phase 0: flat ~21 MB vs +2 MB/compile).
- Chrome DevTools CPU throttling doesn't slow Web Workers. Worker timings under CDP throttling aren't low-end numbers.
- typst-wasm (npm) only accepts relative paths (`main.typ`) and needs COOP/COEP or JSPI. typst.ts's `render_svg` panics on normal documents (use `render_svg_diff`). Details in `spikes/phase0/RESULTS.md`.
- Typst's page frame hashes include source spans: the same text, parsed afresh or reparsed incrementally, can hash differently. Compare page SVGs, not hashes, when checking that two compiles look the same.
- Streaming most corpus documents produces compile-error frames (a cut `#question(` heals to `#question()`); heal's invariants are about parsing, not compiling. Engine tests that assert "no error frames" use documents checked at every prefix (`packages/engine/__tests__/support/documents.ts`).
- The shell prints a zoxide warning on every command; set `_ZO_DOCTOR=0` to silence it.
- Visual baselines made outside Docker (plain `vitest` in `tools/browser-suites`) differ from CI's in fonts and
  antialiasing: the `visual` project only exists when `scripts/visual.mjs` runs it in the container.
- Paged pages are canvases by default (`mountPaged`, `mountTypstream` and `<Typstream>` ask the engine for drawings, #14).
  A test that inspects a page's SVG (its `<use>`s, `<image>`s, `<a>`s in the shadow root) passes `renderer: "svg"`, or
  opens the document without `pageFormat: "drawing"`.
- edu's Typst assumes the engine's layout profile (#129): its gaps are smaller because line boxes hold the room above
  capitals and below the baseline. Compiled natively without `LAYOUT_PROFILE` in front (as `corpus:validate` puts
  it), titles overlap. edu's and html-compat's own tests compare engine-wasm with native typst without it, alike.
- Vite rewrites only `new URL("literal", import.meta.url)` to files outside a package's root (workers, fonts): a URL
  built from a variable base 404s in browser tests.
