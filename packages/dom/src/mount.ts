// mountTypstream (PLAN §4.1, §7): a streaming Typst document in an element,
// with no framework. It opens a document on an engine, feeds it a growing
// `source` or a `stream` of chunks, and shows each artifact with the renderer
// for its target. The React bindings are a thin layer over it, calling
// `update()` with their props on every render, so every option can change at
// any time and `update()` only acts on what differs.
//
// Documents compile only while their element is near the viewport or they are
// streaming (`lazy`): a chat history of fifty finished answers shares one worker,
// and only the visible ones are opened and compiled.

import type {
  ClipboardContent,
  CompiledEvent,
  CompileTarget,
  Diagnostic,
  DocumentEvent,
  DocxFonts,
  FallbackEvent,
  FileDelta,
  LoadedFontFamily,
  Range,
  RenderedEvent,
  TemplateSpec,
  TypstreamPlugin,
  WatchdogEvent,
} from "@typstream/core";
import type { DocumentOptions, DocumentState, DocumentStatus, Engine, EngineDocument } from "@typstream/engine";
import { copyDocument } from "./export/clipboard";
import { standalonePages } from "./export/pages";
import { type StandaloneHtmlOptions, standaloneHtml } from "./export/standalone";
import type { AnimateOptions } from "./html/animate";
import { registerLoadedFont, registerTypstFonts, type TypstFont } from "./html/fonts";
import { createHtmlRenderer, type HtmlRenderer } from "./html/renderer";
import type { IslandRenderers } from "./islands";
import { REFLOW_PREAMBLE, reflowInputs } from "./paged/mount";
import { createPagedView, type PagedView } from "./paged/view";
import { type StreamText, subscribeStream } from "./stream";

/** Options of a {@link MountedTypstream}'s exports. @public */
export interface TypstreamExportOptions {
  /**
   * `sys.inputs` for this export only, over the template's and the mount's
   * `inputs`: a teacher's copy (`{ showAnswers: "true" }`) of a preview that
   * shows the student's.
   */
  inputs?: Record<string, string>;
}

/**
 * How {@link MountedTypstream.exportDocx} makes the file.
 * @public
 */
export interface TypstreamDocxExportOptions extends TypstreamExportOptions {
  /**
   * Embed each font whole (`"full"`, the default), so text typed into the file later keeps its font, or as a subset of
   * the glyphs the document uses (`"subset"`: a few kilobytes a face instead of hundreds). A character typed later that
   * a subset lacks shows in a fallback font; Basic Latin and Latin-1 are always kept.
   */
  fonts?: DocxFonts;
}

/**
 * How {@link MountedTypstream.exportHtml} makes the file.
 * @public
 */
export interface TypstreamHtmlExportOptions extends StandaloneHtmlOptions, TypstreamExportOptions {
  /**
   * Laid out as the pages, as the HTML target shows them ({@link standalonePages}, the mount's Typst fonts
   * embedded). Default true; `false` gives Typst's HTML in a reading layout ({@link standaloneHtml}).
   */
  pages?: boolean;
}

/** Options of {@link mountTypstream}. @public */
export interface TypstreamOptions {
  /** Compiles the document. Documents on one engine share its worker and compile one at a time. */
  engine: Engine;
  /** The document so far: its whole text, growing while it streams. */
  source?: string;
  /**
   * Chunks to read instead of `source`. The document starts over when a new
   * stream is given, and is complete when the stream ends.
   *
   * A stream is read once, however many mounts are given it: each shows all
   * of its text, including what arrived before it mounted, so a mount replaced
   * while the stream continues (React StrictMode mounts twice) loses nothing.
   * The stream is closed (`return()`) when a chunk arrives after the last mount
   * reading it was destroyed; a mount given it later shows what was read, as a
   * finished document. To show an answer from the start again, pass a new stream.
   */
  stream?: AsyncIterable<string> | null;
  /**
   * More `source` is coming. While false (default) the source is complete and
   * compiles strictly (final mode); going back to true starts the document over.
   */
  isStreaming?: boolean;
  /**
   * While `isStreaming`: the part of `source` being written, in `source`'s offsets, such as a
   * model rewriting one question of a finished document (PLAN §5.2). Only it heals as text
   * being typed; the rest is settled and shows as it did. A finished document given a range
   * streams again without starting over, and finishes when `isStreaming` turns false. Keep it
   * block-aligned, as `EngineDocument.setStreamingRange` says. Ignored with `stream`.
   */
  streamingRange?: Range | null;
  /** Default `html`. */
  target?: CompileTarget;
  /**
   * Paged target. `fixed` (default): the document's pages at their own size,
   * scaled down to fit the element. `fit-width`: the same pages scaled up or
   * down to the element's width; both show the pages the PDF has. `reflow`:
   * the document laid out again on pages as wide as the element, so lines and
   * pages break elsewhere than in the PDF (for narrow panels).
   */
  layout?: "fixed" | "fit-width" | "reflow";
  /** Paged `reflow` layout: `a4` proportions (default) or one page as tall as the content (`auto`). */
  pageHeight?: "a4" | "auto";
  /** Typst evaluated before the document, after the plugins' and the template's. */
  preamble?: string;
  /**
   * Name of a template from the plugins' `templates` (the last plugin's, if
   * two have one by that name): its preamble and default inputs apply.
   */
  template?: string;
  /** `sys.inputs`, over the template's. */
  inputs?: Record<string, string>;
  /** Files the document reads (images, data), relative to its root. */
  files?: FileDelta;
  /**
   * Gives the bytes of images the document names but `files` doesn't have,
   * such as URLs a model wrote (`fetchImages({ hosts })` from
   * `@typstream/engine/images` downloads those). Without it nothing is fetched, and
   * such images show as placeholders. The latest one is called, so it may
   * change between updates; adding or removing it reopens the document.
   */
  resolveImage?: DocumentOptions["resolveImage"];
  /** Healing options; plugins' heal handlers and lint settings are added to them. */
  heal?: DocumentOptions["heal"];
  /** Overrides the engine's compile schedule for this document. */
  schedule?: DocumentOptions["schedule"];
  /**
   * Plugins (PLAN §8.0): their engine files, packages, preambles and fixer
   * modules, heal handlers and lint settings, templates, sanitizer allowances
   * and stylesheets. A key given twice is loaded once, as its last definition;
   * plugins load after their dependencies, which must be among them. Fonts
   * load only from the engine's own plugins (`createEngine`); the families
   * font catalogues load (`engine.fontCatalogues`) show in the HTML target too.
   */
  plugins?: readonly TypstreamPlugin[];
  /** More CSS for the HTML target, after the plugins'. */
  stylesheets?: readonly string[];
  /** Fade in new words while streaming (HTML target). Default false. */
  animated?: boolean | AnimateOptions;
  /** Show a caret after the last text while streaming (HTML target). Default false. */
  caret?: boolean;
  /**
   * HTML target: Typst's fonts, registered as web fonts so the text is set as on the pages (`registerTypstFonts`).
   * The `typstream` package passes the engine's.
   */
  fonts?: readonly TypstFont[];
  /** HTML target: `auto` (default) follows the page's `color-scheme`. */
  theme?: "auto" | "light" | "dark";
  /** `target` of external links; `null` keeps them in the same tab. Default `_blank`. */
  linkTarget?: string | null;
  /** Paged target: selectable text over the pages. Default true. */
  textLayer?: boolean;
  /**
   * Paged target: `canvas` (default) paints pages the engine sends as drawings,
   * a millisecond or two per streamed update; `svg` puts every page's SVG in
   * the DOM (12–31 ms per update for a dense page, #14). Pages the engine
   * can't draw are SVG either way.
   */
  renderer?: "canvas" | "svg";
  /**
   * Island renderers by name (PLAN §8.4): markers whose name a plugin
   * declares are mounted over their fallback drawing. Changing the object
   * remounts every island, so keep it stable. @beta
   */
  islands?: IslandRenderers;
  /**
   * Open and compile the document only while the element is near the viewport
   * or the document is streaming. Default true.
   */
  lazy?: boolean;
  /** The document's status changed. */
  onStatusChange?: (status: DocumentStatus, state: DocumentState) => void;
  /** A compile finished with new diagnostics (in input coordinates). */
  onDiagnostics?: (diagnostics: Diagnostic[], state: DocumentState) => void;
  /**
   * An artifact was handed to the renderer: what its compile cost and took
   * (heal patches, fixers, fallback level) and what drawing it cost. For
   * telemetry (PLAN §8.6); the library sends nothing itself.
   */
  onRendered?: (event: RenderedEvent) => void;
  /**
   * A compile's output wasn't the document as it is: the last good render
   * stayed, the tail showed as plain text, or blocks showed as error boxes.
   * The event holds the input and healed source, to collect as a test case.
   */
  onFallback?: (event: FallbackEvent) => void;
  /** A compile ran past the watchdog's budget or crashed the worker. */
  onWatchdog?: (event: WatchdogEvent) => void;
}

/** A document mounted by {@link mountTypstream}. @public */
export interface MountedTypstream {
  /** The element passed to `mountTypstream`. */
  readonly element: HTMLElement;
  /**
   * The engine document; `null` until the element first comes near the
   * viewport (see `lazy`). A new one when the engine, preamble, heal or schedule
   * options change.
   */
  readonly document: EngineDocument | null;
  /** The document's state, `null` before it opens. */
  getState(): DocumentState | null;
  /** Calls `listener` whenever `getState()` changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Applies new options. Anything left out goes back to its default. */
  update(options: TypstreamOptions): void;
  /**
   * Exports the document as PDF (#18), from the engine that compiles the
   * preview. Its inputs are the template's, `inputs` and `options.inputs`,
   * without reflow's page size, so it prints at the document's own size.
   * Opens a document that hasn't opened yet (see `lazy`). Rejects with the
   * engine's `ExportError`.
   */
  exportPdf(options?: TypstreamExportOptions): Promise<Uint8Array>;
  /**
   * Exports the document as an HTML file that opens on its own, laid out as
   * the pages ({@link standalonePages}; `pages: false` for {@link standaloneHtml}'s
   * reading layout), with the mount's plugins, `stylesheets`, `theme`, its
   * Typst fonts and the fonts it uses from the engine's font catalogues;
   * `options` add to or override them (a `mathFont`, a `title`). Otherwise as
   * {@link MountedTypstream.exportPdf}, `options.inputs` included.
   */
  exportHtml(options?: TypstreamHtmlExportOptions): Promise<string>;
  /**
   * Exports the document as an editable DOCX file that Word lays out as the PDF (#131): its paragraphs, lists and
   * tables, Typst's fonts embedded. Equations, images and drawings hold their place as empty space for now.
   * Otherwise as {@link MountedTypstream.exportPdf}. @beta
   */
  exportDocx(options?: TypstreamDocxExportOptions): Promise<Uint8Array>;
  /**
   * Exports the document for the clipboard: HTML that keeps its formatting when pasted into Google Docs, Word or
   * LibreOffice, and its text. For writing it yourself (in a `copy` event); {@link MountedTypstream.copyToClipboard}
   * writes it for you. Otherwise as {@link MountedTypstream.exportPdf}. @beta
   */
  exportClipboard(options?: TypstreamExportOptions): Promise<ClipboardContent>;
  /**
   * Copies the document, formatted, to the clipboard ({@link copyDocument}): a paste into Google Docs, Word or
   * LibreOffice keeps its fonts, sizes, colours, headings, lists, tables and pictures, and its equations (Word's own
   * math in Word, pictures elsewhere); a paste anywhere else gets its text. Call it from the click that asks for it:
   * browsers write to the clipboard only during a user's action. Resolves once it's there. @beta
   */
  copyToClipboard(options?: TypstreamExportOptions): Promise<void>;
  /** The source the exports compile (the healed input); opens the document if needed. */
  exportSource(): string;
  /** Disposes the document and removes what was rendered. The engine stays (it isn't ours). */
  destroy(): void;
}

// --- helpers --------------------------------------------------------------------------

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/**
 * Structural equality for plain options (objects, arrays, primitives), identity
 * for everything else (functions, plugins' bytes): inline objects in props don't
 * reopen the document on every render.
 */
const equal = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && equal(a[k], b[k]));
};

/** Within one screen of the viewport, as the paged view draws pages. */
const LAZY_MARGIN = "50%";
/** Wait this long after the element's width last changed before recompiling reflowed pages (ms). */
const RESIZE_DEBOUNCE = 150;
/** How many page counts the HTML view compiles with for one source and inputs (Typst lays a document out 5 times at most). */
const MAX_PAGE_COUNTS = 5;

/** How the document is opened: a change to any of these opens a new one. */
interface OpenKey {
  engine: Engine;
  /** The engine resolves them and applies their facets (preambles before `preamble`). */
  plugins: readonly TypstreamPlugin[];
  preamble: string;
  heal: DocumentOptions["heal"];
  schedule: DocumentOptions["schedule"];
  images: boolean;
}

/** The template named `o.template`, the last plugin's if two have one by that name. */
const templateOf = (o: TypstreamOptions): TemplateSpec | undefined =>
  o.template
    ? (o.plugins ?? [])
        .flatMap((p) => p.templates ?? [])
        .filter((t) => t.name === o.template)
        .pop()
    : undefined;

const openKey = (o: TypstreamOptions): OpenKey => {
  const preamble = [
    // Whatever the target, so switching targets doesn't reopen the document: without
    // reflow's inputs the preamble does nothing.
    o.layout === "reflow" ? REFLOW_PREAMBLE : undefined,
    templateOf(o)?.preamble,
    o.preamble,
  ]
    .filter((p) => p)
    .join("\n");
  return {
    engine: o.engine,
    plugins: o.plugins ?? [],
    preamble,
    heal: o.heal,
    schedule: o.schedule,
    images: !!o.resolveImage,
  };
};

const sameKey = (a: OpenKey, b: OpenKey) =>
  a.engine === b.engine &&
  a.preamble === b.preamble &&
  a.images === b.images &&
  equal(a.plugins, b.plugins) &&
  equal(a.heal, b.heal) &&
  equal(a.schedule, b.schedule);

/** Removed files become `null` deletions; changed ones are sent again. */
const filesDelta = (from: FileDelta, to: FileDelta): FileDelta | null => {
  const delta: FileDelta = {};
  let changed = false;
  for (const path of Object.keys(from)) {
    if (!(path in to)) {
      delta[path] = null;
      changed = true;
    }
  }
  for (const [path, content] of Object.entries(to)) {
    if (from[path] !== content) {
      delta[path] = content;
      changed = true;
    }
  }
  return changed ? delta : null;
};

// --- mount ----------------------------------------------------------------------------

/**
 * The attribute that marks server-rendered HTML in a mount's element (`@typstream/node`'s `renderStaticHtml`, put in
 * a `<div data-typstream-static>`): {@link mountTypstream} leaves it until the document's first artifact is shown,
 * then removes it, so crawlers and the page's first paint have the document and visitors never see an empty element.
 * @public
 */
export const STATIC_HTML_ATTRIBUTE = "data-typstream-static";

/**
 * Renders a streaming Typst document into `element` and keeps it up to date. Children of `element` marked
 * {@link STATIC_HTML_ATTRIBUTE} (the document's server-rendered HTML) stay until its first artifact is shown, and are
 * removed then.
 *
 * @example
 * ```ts
 * const engine = createEngine({ spawn: engineWorker() });
 * const view = mountTypstream(el, { engine, source: "", isStreaming: true });
 * let text = "";
 * for await (const chunk of llmStream) view.update({ engine, source: (text += chunk), isStreaming: true });
 * view.update({ engine, source: text });
 * ```
 * @public
 */
export const mountTypstream = (element: HTMLElement, initial: TypstreamOptions): MountedTypstream => {
  let opts = initial;
  let destroyed = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };

  // The document and what it was last given.
  let doc: EngineDocument | null = null;
  let key: OpenKey | null = null;
  let unsubscribe = () => {};
  let fedText = "";
  let fedFinal = false;
  let fedRange: Range | null = null;
  let fedFiles: FileDelta = {};

  // A `stream` being read (shared with any other mount given it): its text so far, and whether it has ended.
  let stream: AsyncIterable<string> | null = null;
  let reading: { state: StreamText; stop: () => void } | null = null;

  // Visibility (lazy) and the element's width (reflow). An export opens the
  // document whatever its visibility (`exporting`).
  let visible = false;
  let exporting = false;
  let widthInputs: Record<string, string> | null = null;
  // HTML: how many pages the renderer laid the document out on, which html-compat gives `counter(page).final()`.
  let pageCount = 1;
  // How many times it changed for the source and inputs `counted` names.
  let counts = 0;
  let counted = "";
  let io: IntersectionObserver | null = null;
  let ro: ResizeObserver | null = null;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;

  // Renderers: one per target, created when that target's first artifact arrives.
  let html: { renderer: HtmlRenderer; root: HTMLElement; key: unknown[] } | null = null;
  let paged: { view: PagedView; key: unknown[] } | null = null;
  let shown: { artifact: unknown; caret: boolean; final: boolean } | null = null;
  // Families the engine loaded from font catalogues, shown in the HTML target as web fonts (PLAN §6.4).
  let fonts: { engine: Engine; root: HTMLElement; stop: () => void } | null = null;

  // What the callbacks were last told, and the latest compile that published an artifact.
  let lastStatus: DocumentStatus | null = null;
  let lastDiagnostics: Diagnostic[] | null = null;
  let lastOk: CompiledEvent | null = null;

  const streaming = () => (reading ? reading.state.open : (opts.isStreaming ?? false));

  // --- rendering ---

  const dropHtml = () => {
    stopFonts();
    if (!html) return;
    html.renderer.dispose();
    html.root.remove();
    html = null;
  };

  const dropPaged = () => {
    paged?.view.destroy();
    paged = null;
  };

  /**
   * Shows the families the engine loaded, and those it loads from now on, in
   * the HTML renderer's `root`. A family that fails to load leaves its text in
   * the page's font.
   */
  const showFonts = (root: HTMLElement) => {
    const { engine } = opts;
    if (fonts?.engine === engine && fonts.root === root) return;
    fonts?.stop();
    const show = (font: LoadedFontFamily) => registerLoadedFont(font, root).catch(() => {});
    const stop = engine.onEvent((event) => {
      if (event.type === "font") void show(event.font);
    });
    fonts = { engine, root, stop };
    // An engine from before font catalogues has no `fonts`.
    for (const font of engine.fonts ?? []) void show(font);
  };

  const stopFonts = () => {
    fonts?.stop();
    fonts = null;
  };

  /** `doc`'s plugins as the engine resolved them: dependencies first, each key once. */
  const htmlRenderer = (plugins: readonly TypstreamPlugin[]): HtmlRenderer => {
    const animation = typeof opts.animated === "object" ? opts.animated : undefined;
    const want = [opts.theme, animation, plugins, opts.stylesheets, opts.linkTarget, opts.islands, opts.layout];
    if (html && equal(html.key, want)) return html.renderer;
    dropHtml();
    const root = element.ownerDocument.createElement("div");
    element.append(root);
    if (opts.fonts) registerTypstFonts(opts.fonts, element.ownerDocument);
    const renderer = createHtmlRenderer(root, {
      ...(opts.theme ? { theme: opts.theme } : {}),
      ...(animation ? { animation } : {}),
      ...(plugins.length ? { plugins } : {}),
      ...(opts.stylesheets ? { stylesheets: opts.stylesheets } : {}),
      ...(opts.linkTarget !== undefined ? { linkTarget: opts.linkTarget } : {}),
      ...(opts.islands ? { islands: opts.islands, file: (path: string) => doc?.file(path) ?? null } : {}),
      ...(opts.layout ? { layout: opts.layout } : {}),
      onPages: (count) => {
        if (count === pageCount) return;
        // A document whose length depends on its page count (`#if counter(page).final().first() > 1 [short] else
        // [long]`) would compile again for ever: as Typst stops after 5 layouts, a few counts per source and
        // inputs, then the last stays.
        const revision = `${reading ? reading.state.text : (opts.source ?? "")}\u0000${JSON.stringify([exportInputs(), widthInputs])}`;
        if (revision !== counted) {
          counted = revision;
          counts = 0;
        }
        if (++counts > MAX_PAGE_COUNTS) return;
        pageCount = count;
        sync();
      },
    });
    html = { renderer, root, key: want };
    shown = null;
    return renderer;
  };

  const pagedView = (plugins: readonly TypstreamPlugin[]): PagedView => {
    const want = [opts.layout, opts.linkTarget, opts.textLayer, plugins, opts.islands];
    if (paged && equal(paged.key, want)) return paged.view;
    dropPaged();
    const view = createPagedView(element, {
      ...(opts.layout ? { layout: opts.layout } : {}),
      ...(opts.linkTarget !== undefined ? { linkTarget: opts.linkTarget } : {}),
      ...(opts.textLayer !== undefined ? { textLayer: opts.textLayer } : {}),
      ...(opts.islands ? { islands: opts.islands, plugins, file: (path: string) => doc?.file(path) ?? null } : {}),
    });
    paged = { view, key: want };
    shown = null;
    return view;
  };

  /** What to tell `onRendered`: the report of the compile that made the artifact (which came before its state). */
  const rendered = (state: DocumentState, renderMs: number, blocks?: number): RenderedEvent | null => {
    if (!lastOk || lastOk.rev !== state.artifactRev) return null;
    const { type, status, ...report } = lastOk;
    return { ...report, type: "rendered", renderMs, ...(blocks !== undefined ? { blocks } : {}) };
  };

  /**
   * Removes the server's HTML of the document (children marked {@link STATIC_HTML_ATTRIBUTE}) once an artifact is shown,
   * in the same task: no frame shows neither (the paged view draws visible pages in the next animation frame, before
   * it paints). Until then it stays, through a remount (StrictMode), a document that hasn't opened (lazy, out of view)
   * and compiles that fail.
   */
  const dropStatic = () => {
    for (const child of [...element.children]) if (child.hasAttribute(STATIC_HTML_ATTRIBUTE)) child.remove();
  };

  /** Shows the state's artifact if the renderer doesn't have it yet. Renderers follow the artifact's target. */
  const render = (state: DocumentState) => {
    const { artifact } = state;
    if (!artifact) return;
    if (artifact.target === "html") {
      dropPaged();
      const renderer = htmlRenderer(doc?.plugins ?? []);
      showFonts(renderer.root);
      const caret = (opts.caret ?? false) && !state.final;
      if (shown?.artifact === artifact && shown.caret === caret && shown.final === state.final) return;
      shown = { artifact, caret, final: state.final };
      const result = renderer.update(artifact.html, {
        animate: !!opts.animated && !state.final,
        caret,
        stable: state.final ? null : state.heal.stableOffset,
      });
      dropStatic();
      const event = opts.onRendered && rendered(state, result.ms, result.blocks);
      if (event) opts.onRendered?.(event);
    } else {
      dropHtml();
      const view = pagedView(doc?.plugins ?? []);
      if (shown?.artifact === artifact && shown.final === state.final) return;
      shown = { artifact, caret: false, final: state.final };
      const start = performance.now();
      view.render(artifact, { stable: state.final ? null : state.heal.stableOffset });
      dropStatic();
      const event = opts.onRendered && rendered(state, performance.now() - start);
      if (event) opts.onRendered?.({ ...event, pages: artifact.pageCount });
    }
  };

  const onState = (state: DocumentState) => {
    render(state);
    if (state.status !== lastStatus) {
      lastStatus = state.status;
      opts.onStatusChange?.(state.status, state);
    }
    if (state.diagnostics !== lastDiagnostics) {
      lastDiagnostics = state.diagnostics;
      if (state.lastCompile) opts.onDiagnostics?.(state.diagnostics, state);
    }
    notify();
  };

  const onEvent = (event: DocumentEvent) => {
    if (event.type === "compiled" && event.status === "ok") lastOk = event;
    else if (event.type === "fallback") opts.onFallback?.(event);
    else if (event.type === "watchdog") opts.onWatchdog?.(event);
  };

  // --- the document ---

  const close = () => {
    unsubscribe();
    doc?.dispose();
    doc = null;
    key = null;
  };

  // Both targets: HTML is laid out on pages too, whose size html-compat reads from reflow's inputs.
  const reflow = () => opts.layout === "reflow";

  /** The document's inputs without reflow's page size: what exports compile with, plus an export's own. */
  const exportInputs = (extra?: Record<string, string>): Record<string, string> => ({
    ...templateOf(opts)?.inputs,
    ...opts.inputs,
    ...extra,
  });

  const measure = () => {
    const width = element.clientWidth;
    widthInputs = width > 0 ? reflowInputs(width, opts.pageHeight ?? "a4") : null;
  };

  const observeWidth = () => {
    if (!reflow()) {
      ro?.disconnect();
      ro = null;
      clearTimeout(resizeTimer);
      widthInputs = null;
      return;
    }
    if (ro) return;
    // The first width compiles right away; later ones once resizing pauses.
    // Meanwhile the old pages scale to the new width.
    measure();
    ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        measure();
        sync();
      }, RESIZE_DEBOUNCE);
    });
    ro.observe(element);
  };

  /** Brings the document in line with `opts`, if it should compile now. */
  const sync = () => {
    if (destroyed) return;
    observeWidth();
    const lazy = (opts.lazy ?? true) && typeof IntersectionObserver !== "undefined";
    if (lazy && !io) {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry || entry.isIntersecting === visible) return;
          visible = entry.isIntersecting;
          sync();
        },
        { rootMargin: LAZY_MARGIN },
      );
      io.observe(element);
    } else if (!lazy && io) {
      io.disconnect();
      io = null;
    }
    // Offscreen and complete: changes wait until it scrolls into view.
    if (lazy && !visible && !streaming() && !exporting) return;

    const target = opts.target ?? "html";
    const pageFormat = opts.renderer === "svg" ? "svg" : "drawing";
    const inputs = {
      ...exportInputs(),
      ...widthInputs,
      ...(target === "html" && pageCount > 1 ? { "typstream-page-count": String(pageCount) } : {}),
    };
    const files = opts.files ?? {};
    const text = reading ? reading.state.text : (opts.source ?? "");
    const final = !streaming();
    const range = final || reading ? null : (opts.streamingRange ?? null);

    const want = openKey(opts);
    if (!doc || !key || !sameKey(key, want)) {
      close();
      key = want;
      doc = opts.engine.open({
        target,
        pageFormat,
        inputs,
        text,
        files,
        ...(want.plugins.length ? { plugins: want.plugins } : {}),
        ...(want.preamble ? { preamble: want.preamble } : {}),
        ...(want.heal ? { heal: want.heal } : {}),
        ...(want.schedule ? { schedule: want.schedule } : {}),
        ...(want.images ? { resolveImage: (path, o) => opts.resolveImage?.(path, o) } : {}),
      });
      fedText = text;
      fedFinal = false;
      fedRange = range;
      if (range) doc.setStreamingRange(range);
      fedFiles = files;
      lastDiagnostics = null;
      lastOk = null;
      const stopState = doc.subscribe(onState);
      const stopEvents = doc.onEvent(onEvent);
      unsubscribe = () => {
        stopState();
        stopEvents();
      };
    } else {
      doc.setPageFormat(pageFormat);
      doc.setTarget(target);
      doc.setInputs(inputs);
      const delta = filesDelta(fedFiles, files);
      fedFiles = files;
      if (delta) doc.setFiles(delta);
      if (range) {
        // Writing into a range: an edit, not a regenerated answer, so a finished document goes on.
        if (text !== fedText) {
          // Typed at the range's end: the edit itself, which moves the range too. A diff could put
          // it elsewhere (a chunk ending like the next block starts), and moving the range back
          // costs a re-lint.
          const at = fedRange?.from === range.from ? fedRange.to : -1;
          const grown = at >= 0 && text.length - fedText.length === range.to - at;
          if (grown && text.startsWith(fedText.slice(0, at)) && text.endsWith(fedText.slice(at))) {
            doc.applyEdit({ from: at, to: at, insert: text.slice(at, range.to) });
          } else doc.set(text);
          fedText = text;
        }
        const now = doc.getState().streamingRange;
        if (now?.from !== range.from || now.to !== range.to) doc.setStreamingRange(range);
      } else if (text !== fedText || final !== fedFinal || fedRange) {
        if (fedRange && !final) doc.setStreamingRange(null);
        // A finished document streaming again is a regenerated answer: start over.
        if (fedFinal && !final && !fedRange) doc.reset(text);
        else if (!fedFinal && !fedRange && text.startsWith(fedText)) {
          if (text.length > fedText.length) doc.push(text.slice(fedText.length));
        } else if (text !== fedText) doc.set(text);
        fedText = text;
      }
      fedRange = range;
    }
    if (final && !fedFinal) doc.finish();
    fedFinal = final;
    onState(doc.getState());
  };

  const apply = (next: TypstreamOptions) => {
    opts = next;
    const nextStream = next.stream ?? null;
    if (nextStream !== stream) {
      reading?.stop();
      stream = nextStream;
      reading = nextStream ? subscribeStream(nextStream, sync) : null;
    }
    sync();
  };

  apply(initial);

  /** The document for an export, opened now if it hasn't been. */
  const exportDoc = (): EngineDocument => {
    if (destroyed) throw new Error("mountTypstream: the mount is destroyed");
    if (!doc) {
      exporting = true;
      sync();
    }
    if (!doc) throw new Error("mountTypstream: the document didn't open");
    return doc;
  };

  return {
    element,
    get document() {
      return doc;
    },
    getState: () => doc?.getState() ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(next) {
      if (!destroyed) apply(next);
    },
    exportPdf: async (options) => exportDoc().exportPdf({ inputs: exportInputs(options?.inputs) }),
    exportDocx: async (options) =>
      exportDoc().exportDocx({
        inputs: exportInputs(options?.inputs),
        ...(options?.fonts ? { fonts: options.fonts } : {}),
      }),
    exportClipboard: async (options) => exportDoc().exportClipboard({ inputs: exportInputs(options?.inputs) }),
    // Not async: the clipboard write has to start before anything is awaited (Safari).
    copyToClipboard: (options) => {
      let content: Promise<ClipboardContent>;
      try {
        content = exportDoc().exportClipboard({ inputs: exportInputs(options?.inputs) });
      } catch (error) {
        return Promise.reject(error);
      }
      return copyDocument(content);
    },
    async exportHtml({ inputs, pages = true, ...options } = {}) {
      const exported = exportDoc();
      const compile = (count: number) =>
        exported.exportHtml({
          inputs: { ...exportInputs(inputs), ...(count > 1 ? { "typstream-page-count": String(count) } : {}) },
          // Laid out as pages: with the anchors html-compat writes each block's page settings on.
          ...(pages ? { anchors: true } : {}),
        });
      // The HTML view's count to begin with, when it shows this document: then one compile is usually enough.
      let count = pages && (opts.target ?? "html") === "html" ? pageCount : 1;
      let html = await compile(count);
      const file = {
        ...(opts.theme ? { theme: opts.theme } : {}),
        ...options,
        plugins: [...exported.plugins, ...(options.plugins ?? [])],
        stylesheets: [...(opts.stylesheets ?? []), ...(options.stylesheets ?? [])],
        fonts: [...(opts.engine.fonts ?? []), ...(options.fonts ?? [])],
      };
      if (!pages) return standaloneHtml(html, file);
      // Laid out, then compiled again with the count it was laid out on (`counter(page).final()`, an exam's "2 / 3"),
      // until the count holds; a few times at most, as the view does.
      let laidOut = count;
      const layOut = () =>
        standalonePages(html, {
          ...file,
          ...(opts.fonts ? { typstFonts: opts.fonts } : {}),
          document: element.ownerDocument,
          onPages: (n) => {
            laidOut = n;
          },
        });
      let out = await layOut();
      for (let i = 1; i < MAX_PAGE_COUNTS && laidOut !== count; i++) {
        count = laidOut;
        html = await compile(count);
        out = await layOut();
      }
      return out;
    },
    exportSource: () => exportDoc().exportSource(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      reading?.stop();
      reading = null;
      io?.disconnect();
      ro?.disconnect();
      clearTimeout(resizeTimer);
      close();
      dropHtml();
      dropPaged();
      listeners.clear();
    },
  };
};
