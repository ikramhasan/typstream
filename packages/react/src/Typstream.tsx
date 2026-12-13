// <Typstream> (PLAN §7): a thin layer over @typstream/dom's mountTypstream.
// The div is React's; everything inside it belongs to the DOM renderers, which
// React never touches. The mount follows the component's lifetime (so it is
// StrictMode-safe: the second mount opens a fresh document), and every render
// passes the latest props to `update()`, which acts only on what changed.

import { type ClipboardContent, trustedHTML } from "@typstream/core";
import {
  type MountedTypstream,
  mountTypstream,
  registerMathFont,
  STATIC_HTML_ATTRIBUTE,
  type TypstreamDocxExportOptions,
  type TypstreamExportOptions,
  type TypstreamHtmlExportOptions,
  type TypstreamOptions,
} from "@typstream/dom";
import type { DocumentState, EngineDocument } from "@typstream/engine";
import {
  type CSSProperties,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { mergeDefaults, type TypstreamDefaults, useTypstreamDefaults } from "./context";
import { acquireEngine, releaseEngine } from "./engine";
import { createIslandStore, islandPortals } from "./islands";

/**
 * Props of {@link Typstream}: the document (`source` or `stream`), how to
 * compile and show it, and callbacks. Unset settings come from the nearest
 * {@link TypstreamProvider}, then the defaults.
 * @public
 */
export interface TypstreamProps
  extends TypstreamDefaults,
    Pick<TypstreamOptions, "source" | "stream" | "isStreaming" | "streamingRange" | "onStatusChange"> {
  /**
   * The document as static HTML, from `@typstream/node`'s `renderStaticHtml` (`html`): rendered on the server inside
   * the element, so search engines, link previews and readers without JavaScript get the document, and shown until
   * the engine has drawn it, which then replaces it. Only HTML typstream wrote: it goes into the page as it is.
   */
  staticHtml?: string;
  /** Receives the instance's {@link TypstreamHandle}, e.g. `useTypstream().ref`. */
  ref?: Ref<TypstreamHandle>;
  /** Of the element the document renders into. */
  className?: string;
  /** Of the element the document renders into. */
  style?: CSSProperties;
  /** Of the element the document renders into. */
  id?: string;
}

/**
 * A `<Typstream>` instance, for reading its document from outside (see
 * {@link useTypstream}). The same object for the component's lifetime.
 * @public
 */
export interface TypstreamHandle {
  /** The element the document renders into, while mounted. */
  readonly element: HTMLElement | null;
  /** The engine document, once it has opened (documents open lazily, near the viewport). */
  readonly document: EngineDocument | null;
  /** The document's state; `null` before it opens. */
  getState(): DocumentState | null;
  /** Calls `listener` whenever `getState()` or `document` changes. */
  subscribe(listener: () => void): () => void;
  /**
   * Exports the document as PDF (#18), compiled by the engine that renders the
   * preview. It compiles with the template's inputs, the `inputs` prop and
   * `options.inputs` (a teacher's copy: `{ showAnswers: "true" }`), but not a
   * `layout="reflow"` preview's page size, so it prints at the document's
   * own size. Opens a lazy document that hasn't opened yet. Rejects with the
   * engine's `ExportError`, or an `Error` when the component isn't mounted.
   */
  exportPdf(options?: TypstreamExportOptions): Promise<Uint8Array>;
  /**
   * Exports the document as an HTML file that opens on its own, laid out as
   * the pages (see `standalonePages` in `@typstream/dom`; `pages: false` for
   * `standaloneHtml`'s reading layout), with the component's plugins,
   * `stylesheets`, `theme` and Typst fonts. `options` add to or override them
   * (a `mathFont`, a `title`). Otherwise as {@link TypstreamHandle.exportPdf},
   * `options.inputs` included.
   */
  exportHtml(options?: TypstreamHtmlExportOptions): Promise<string>;
  /**
   * Exports the document as an editable DOCX file that Word lays out as the PDF (#131). Otherwise as
   * {@link TypstreamHandle.exportPdf}, `options.inputs` included. @beta
   */
  exportDocx(options?: TypstreamDocxExportOptions): Promise<Uint8Array>;
  /**
   * Exports the document for the clipboard: HTML that keeps its formatting when pasted into Google Docs, Word or
   * LibreOffice, and its text, for writing it yourself. Otherwise as {@link TypstreamHandle.exportPdf}. @beta
   */
  exportClipboard(options?: TypstreamExportOptions): Promise<ClipboardContent>;
  /**
   * Copies the document, formatted, to the clipboard: a paste into Google Docs, Word or LibreOffice keeps its fonts,
   * headings, lists, tables, pictures and equations, a paste anywhere else its text. Call it from the click that asks
   * for it (browsers write to the clipboard only during a user's action). Otherwise as
   * {@link TypstreamHandle.exportPdf}. @beta
   */
  copyToClipboard(options?: TypstreamExportOptions): Promise<void>;
  /**
   * The source the exports compile: the healed input, as a `.typ` file would
   * hold it. Opens a lazy document that hasn't opened yet. Throws when the
   * component isn't mounted.
   */
  exportSource(): string;
}

/**
 * A handle whose mount can come and go (StrictMode mounts twice). Exports go to
 * the current mount's, which leave out reflow's page size (`document`'s don't).
 * @internal
 */
export const createHandle = () => {
  let mounted: MountedTypstream | null = null;
  let stop = () => {};
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const mount = () => {
    if (!mounted) throw new Error("<Typstream> isn't mounted");
    return mounted;
  };
  const handle: TypstreamHandle = {
    get element() {
      return mounted?.element ?? null;
    },
    get document() {
      return mounted?.document ?? null;
    },
    getState: () => mounted?.getState() ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    exportPdf: async (options) => mount().exportPdf(options),
    exportHtml: async (options) => mount().exportHtml(options),
    exportDocx: async (options) => mount().exportDocx(options),
    exportClipboard: async (options) => mount().exportClipboard(options),
    // The write starts before this returns: an async function runs to its first `await` at once.
    copyToClipboard: async (options) => mount().copyToClipboard(options),
    exportSource: () => mount().exportSource(),
  };
  const attach = (next: MountedTypstream | null) => {
    stop();
    mounted = next;
    stop = next ? next.subscribe(notify) : () => {};
    notify();
  };
  return { handle, attach };
};

/** Every MathML-capable document on the page shares one registration. */
const registered = new Set<string>();
const useMathFont = (url: string | URL | undefined) => {
  useEffect(() => {
    if (!url || registered.has(String(url))) return;
    registered.add(String(url));
    registerMathFont(url).catch((error) => {
      registered.delete(String(url));
      globalThis.reportError?.(error);
    });
  }, [url]);
};

/**
 * Renders a streaming Typst document: pass the text so far as `source` while
 * `isStreaming`, or a `stream` of chunks. Heals each prefix, compiles it in the
 * engine's worker and shows HTML (default) or pages, keeping the last good
 * output while a prefix doesn't compile.
 *
 * @example
 * ```tsx
 * <Typstream source={part.text} isStreaming={status === "streaming"} animated caret />
 * ```
 * @public
 */
export const Typstream = ({ ref, className, style, id, staticHtml, ...props }: TypstreamProps) => {
  const { engine: explicit, mathFont, islands: components, ...rest } = mergeDefaults(useTypstreamDefaults(), props);
  // dom gets renderers that record islands in the store; they change only with the names, since
  // new renderers remount every island. The components are read at render.
  const [store] = useState(createIslandStore);
  const names = Object.keys(components ?? {})
    .sort()
    .join("\n");
  const islands = useMemo(() => (names ? store.renderers(names.split("\n")) : undefined), [store, names]);
  const entries = useSyncExternalStore(store.subscribe, store.get, store.get);
  const options: Omit<TypstreamOptions, "engine"> = islands ? { ...rest, islands } : rest;
  const element = useRef<HTMLDivElement>(null);
  const mounted = useRef<{ view: MountedTypstream; engine: TypstreamOptions["engine"] } | null>(null);
  const [{ handle, attach }] = useState(createHandle);
  useImperativeHandle(ref, () => handle, [handle]);
  useMathFont(mathFont);

  // The server's HTML of the document, in the element on the server and through hydration: as the element's own
  // HTML, which React sets once and never again (the renderers own the element's content after that), so the first
  // value is kept. A later one replaces it in place while it is still shown. Both through the `typstream` Trusted
  // Types policy (a plain string on the server and where the page has none): under `require-trusted-types-for
  // 'script'`, `innerHTML` refuses plain strings, and React assigns `__html` there when the component mounts in the
  // browser. It is HTML typstream wrote (`renderStaticHtml`), which mountTypstream removes once it shows the document.
  const [initialStatic] = useState(() =>
    staticHtml ? { __html: trustedHTML(`<div ${STATIC_HTML_ATTRIBUTE}="">${staticHtml}</div>`) } : undefined,
  );
  const appliedStatic = useRef(staticHtml);
  useEffect(() => {
    if (appliedStatic.current === staticHtml) return;
    appliedStatic.current = staticHtml;
    const shown = element.current?.querySelector(`:scope > [${STATIC_HTML_ATTRIBUTE}]`);
    if (!shown) return;
    if (staticHtml) shown.innerHTML = trustedHTML(staticHtml);
    else shown.remove();
  }, [staticHtml]);

  // Latest options for the mount effect, which runs only when the engine changes.
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    const engine = explicit ?? acquireEngine();
    const view = mountTypstream(el, { ...latest.current, engine });
    mounted.current = { view, engine };
    attach(view);
    return () => {
      attach(null);
      mounted.current = null;
      view.destroy();
      if (!explicit) releaseEngine();
    };
  }, [explicit, attach]);

  // Every render: the mount compares and applies only what changed.
  useEffect(() => {
    const m = mounted.current;
    if (m) m.view.update({ ...options, engine: m.engine });
  });

  return (
    <>
      <div
        ref={element}
        className={className ? `typstream-host ${className}` : "typstream-host"}
        style={style}
        id={id}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML typstream wrote (renderStaticHtml), set once.
        dangerouslySetInnerHTML={initialStatic}
      />
      {islandPortals(entries, components)}
    </>
  );
};
