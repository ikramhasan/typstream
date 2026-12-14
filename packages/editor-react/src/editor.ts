// useTypstEditor(): a Typst document edited on its own pages (#36), without its chrome (#176). It
// opens the document as <Typstream> does (the provider's engine and settings, the plugins' files,
// packages and preambles, a template), puts @typstream/editor-core's editor on the pages
// <EditorPages> shows, and holds what every editor UI needs around them: the keys of its tools
// (search, print, the paint format brush, the font size, the slash menu, Alt+F10), find and
// replace, zoom, printing, uploads to the app's storage, the plugins' switches. The toolbars,
// menus and forms are the app's (typstream's shadcn registry, or its own), built on the hooks.

import type { FileDelta, TypstreamPlugin } from "@typstream/core";
import {
  applyFormat,
  basicPlugins,
  createEditor,
  type EditorPlugin,
  type EditorView,
  formatAt,
  fromTypstreamPlugin,
  insertBlock,
  insertInline,
  matchesShortcut,
  type TextFormat,
  typstString,
} from "@typstream/editor-core";
import type { DocumentOptions, Engine, EngineDocument, ImageResolver } from "@typstream/engine";
import { acquireEngine, releaseEngine, useTypstreamDefaults } from "@typstream/react";
import { loadSyntax } from "@typstream/syntax";
import {
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type FindState, matchesIn } from "./find";
import { APPLE, REPLACE_KEY, SEL } from "./keys";
import { stepFontSize } from "./size";
import { type SlashSession, slashSession } from "./slash";
import { focusToolbar, openPrompt } from "./toolbar";
import { fileKeyOf, imageCall, imageFiles, type Upload, withoutImage, withUrl } from "./uploads";

/** How the pages are scaled: a factor of their size, or to the editor's width. @beta */
export type Zoom = number | "fit";

/** Options of {@link useTypstEditor}. @beta */
export interface TypstEditorOptions {
  /** The document's Typst. Changing it from outside replaces the text (one edit, kept in the history). */
  source: string;
  /** Called with the new source after every change made in the editor. */
  onChange?: (source: string) => void;
  /**
   * typstream plugins: their engine facets (files, packages, preambles) and their `editor` facets
   * (components in the insert menu, with forms). Default: the provider's.
   */
  plugins?: readonly TypstreamPlugin[];
  /** Editor plugins added to the editor's own (`basicPlugins`: marks, blocks, inserts) and the typstream plugins'. */
  editorPlugins?: readonly EditorPlugin[];
  /** Typst evaluated before the document, after the plugins' and the template's. Default: the provider's. */
  preamble?: string;
  /** A template of the plugins', by name: its preamble and inputs apply. Default: the provider's. */
  template?: string;
  /** `sys.inputs`, over the template's. */
  inputs?: Record<string, string>;
  /** Files the document reads. */
  files?: FileDelta;
  /**
   * Uploads an image the teacher picked, pasted or dropped to the app's storage (S3, a CDN, its own
   * server), resolving with the URL the document will name it by. The image shows at once, read
   * from the file, under a veil that says it is uploading; once this resolves, the source names the
   * URL (`#image("https://…")`), in the undo history too, and `onChange` reports it. If it rejects,
   * the image comes out again and the editor says why. Give a URL that lasts (a presigned GET URL
   * expires), from a host `resolveImage` allows, so the document shows it wherever it's opened next.
   */
  uploadImage?: (file: File) => Promise<string>;
  /**
   * Called when the number of images uploading changes (`uploadImage`): until it is 0, the source
   * names a temporary path for each, so an app that saves on its own can wait for it.
   */
  onUploadingChange?: (uploading: number) => void;
  /**
   * Called when the editor adds files to the document (an image uploaded from the toolbar, pasted or
   * dropped), with the files it added so far: the app keeps them with the source (and gives them
   * back as `files`). For apps without `uploadImage`; with it, images are the app's URLs instead.
   * The editor offers uploads only with one of the two: the source names the files, so without them
   * the pictures would be gone outside this editor.
   */
  onFilesChange?: (added: FileDelta) => void;
  /** Resolves images the document names but has no file for (as `<Typstream>`'s). */
  resolveImage?: DocumentOptions["resolveImage"];
  /** The engine; default the provider's, else the page's shared worker. */
  engine?: Engine;
  /**
   * How the pages sit in the editor at first: `fixed` (default), at their size (100%), or
   * `fit-width`, as wide as the editor (zoom `"fit"`). `setZoom` changes it.
   */
  layout?: "fixed" | "fit-width";
  /** Focus the document once it is laid out. */
  autoFocus?: boolean;
  /** Read-only: select and copy, no changes. */
  readOnly?: boolean;
  /** Shown at the caret while the document is empty. Default: `Write something, or press / to insert`. */
  placeholder?: string;
  /** Called once the editor is mounted, with its view (commands, selection, history). */
  onReady?: (view: EditorView) => void;
}

/** The find bar's search, while it is open. @beta */
export interface FindSession {
  /** What the bar searches for, and the match it is on. */
  find: FindState;
  /** Its replace row shows. */
  replace: boolean;
  /** Opened again (Ctrl+F while open): a UI keys its field on this, so the field takes the keys again. */
  opened: number;
}

/** A plugin's switch (edu's "Show answers"): an input of the document set while it is on. @beta */
export interface EditorSwitch {
  /** The input it sets. */
  input: string;
  /** Its name, for its button and tooltip. */
  label: string;
  /** Its icon's name (lucide's), if it has one. */
  icon?: string;
  /** Whether the document's input has its value now (whoever set it: the app's `inputs` too). */
  active: boolean;
  /** Turns it on or off. */
  toggle(): void;
}

/** What `rootProps` puts on the element around the editor's chrome and pages. @beta */
export interface EditorRootProps {
  /** Marks the element as the editor's root (what `paneOf` keeps menus inside). */
  "data-typst-editor": "";
  /** A press on the room between controls, or around the pages, leaves the caret where it is. */
  onMouseDown: (event: ReactMouseEvent<HTMLElement>) => void;
}

/** An editor and its tools: what {@link useTypstEditor} returns. @beta */
export interface TypstEditorController {
  /** The editor (commands, selection, history), once mounted. */
  readonly view: EditorView | null;
  /** The engine document the editor compiles. */
  readonly document: EngineDocument | null;
  /** Why the editor couldn't start, or a print failed; `null` when nothing did. */
  readonly error: string | null;
  /** Whether the editor is read-only: select and copy, no changes. */
  readonly readOnly: boolean;
  /** For `<EditorPages>`: the element the pages go in. */
  readonly pagesRef: RefObject<HTMLDivElement | null>;
  /** For the element around the chrome and the pages: menus and bars stay inside it. */
  readonly rootProps: EditorRootProps;
  /** Focuses the document. */
  focus(): void;

  /** The pages' zoom. */
  readonly zoom: Zoom;
  /** Zooms the pages (the keys go back to the document). */
  setZoom(zoom: Zoom): void;
  /** The paint format brush while it is picked up; `sticky` keeps it for more than one use. */
  readonly paint: { readonly sticky: boolean } | null;
  /** Picks the brush up with the selection's format (or puts it down); `sticky` keeps it after a use. */
  togglePaint(sticky: boolean): void;
  /** Prints the document (its PDF), in a frame of its own. */
  print(): void;
  /** Whether a print is being prepared. */
  readonly printing: boolean;

  /** The find bar's search while it is open (Ctrl+F, Ctrl+H). */
  readonly find: FindSession | null;
  /** Opens the find bar (with its replace row). */
  openFind(replace: boolean): void;
  /** Changes the find bar's search. */
  setFind(find: FindSession): void;
  /** Closes the find bar, the keys back in the document. */
  closeFind(): void;

  /** The slash menu's session while a `/` typed where a word could start has it open. */
  readonly slash: SlashSession | null;
  /** Closes the slash menu. */
  closeSlash(): void;
  /** Where the open slash menu takes the document's keys (Up, Down, Enter, Escape): `useSlashMenu` sets it. */
  readonly slashKeys: RefObject<((event: KeyboardEvent) => boolean) | null>;

  /** Images on their way to `uploadImage`. */
  readonly uploads: readonly Upload[];
  /** What the last upload came to, for a screen reader. */
  readonly uploadStatus: string;
  /** A failed upload's message, to show until `dismissUploadError`. */
  readonly uploadError: string | null;
  /** Dismisses a failed upload's message, the keys back in the document. */
  dismissUploadError(): void;
  /** Inserts an image file at the caret; `null` where the app keeps no files (no `uploadImage` nor `onFilesChange`). */
  readonly uploadImage: ((file: File) => void) | null;
  /** Inserts an image by its address; `null` without `resolveImage`. */
  readonly imageByUrl: ((url: string) => void) | null;

  /** The document's inputs now: the template's, the app's, and the switches'. */
  readonly inputs: Record<string, string>;
  /** The plugins' switches. */
  readonly switches: readonly EditorSwitch[];
}

const NO_PLUGINS: readonly TypstreamPlugin[] = [];
const NO_EDITOR_PLUGINS: readonly EditorPlugin[] = [];

/** A list of plugins as a key that changes only when their keys do. */
const keysOf = (plugins: readonly { key: string }[]): string => plugins.map((p) => p.key).join("\u0000");

/** A file name Typst can read and a person can recognise: letters, digits, `-`, `_` and `.`. */
const fileName = (name: string): string => {
  const dot = name.lastIndexOf(".");
  const ext = (dot > 0 ? name.slice(dot + 1) : "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const base =
    (dot > 0 ? name.slice(0, dot) : name)
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "image";
  return `${base}.${ext}`;
};

/**
 * The typstream editor without its chrome: opens `source` on the engine, creates the editor on the
 * pages `<EditorPages>` shows, and returns it with what the toolbars, menus and bars act on. Reopens
 * the document (dropping the caret and the history, keeping the text) when its engine, plugins (by
 * key), preamble or `resolveImage` (its presence) change.
 * @beta
 */
export const useTypstEditor = (options: TypstEditorOptions): TypstEditorController => {
  const defaults = useTypstreamDefaults();
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  viewRef.current = view;
  const [doc, setDoc] = useState<EngineDocument | null>(null);
  const [slash, setSlash] = useState<SlashSession | null>(null);
  const slashKeys = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const plugins = options.plugins ?? defaults.plugins ?? NO_PLUGINS;
  const template = options.template ?? defaults.template;
  const preamble = options.preamble ?? defaults.preamble;
  const inputs = options.inputs ?? defaults.inputs;
  const files = options.files ?? defaults.files;
  const resolveImage = options.resolveImage ?? defaults.resolveImage;
  const layout = options.layout ?? (defaults.layout === "fit-width" ? "fit-width" : "fixed");
  const readOnly = !!options.readOnly;
  const latest = useRef(options);
  latest.current = options;
  /** The source the editor last reported, so the prop echoing it back changes nothing. */
  const emitted = useRef(options.source);
  /** The sources reported lately, newest last. */
  const recent = useRef<string[]>([]);

  // The document opens again when what it is opened with changes: its engine, plugins (by key, so
  // arrays written inline don't reopen it on every render), preamble. Opening again drops the
  // caret and the history; the text is kept.
  const pluginKeys = keysOf(plugins);
  const editorPluginKeys = keysOf(options.editorPlugins ?? NO_EDITOR_PLUGINS);
  const opened = useRef({ plugins, editorPlugins: options.editorPlugins, resolveImage });
  opened.current = { plugins, editorPlugins: options.editorPlugins, resolveImage };
  const templateSpec = template
    ? plugins
        .flatMap((p) => p.templates ?? [])
        .filter((t) => t.name === template)
        .pop()
    : undefined;
  const fullPreamble = [templateSpec?.preamble, preamble].filter(Boolean).join("\n");
  /** The plugins' switches that are on (edu's "Show answers"), by input: their inputs go over the others. */
  const [switched, setSwitched] = useState<Record<string, string>>({});
  const allInputs = useMemo(
    () => ({ ...templateSpec?.inputs, ...inputs, ...switched }),
    [templateSpec, inputs, switched],
  );
  /** A switch turned off writes an empty input over the app's or template's that had its value. */
  const onSwitch = useCallback(
    (input: string, on: boolean, value: string) =>
      setSwitched((before) => {
        const next = { ...before };
        if (on) next[input] = value;
        else if ({ ...templateSpec?.inputs, ...inputs }[input] === value) next[input] = "";
        else delete next[input];
        return next;
      }),
    [templateSpec, inputs],
  );
  // The find bar; its search, read by the highlights it draws on the pages.
  const [finding, setFindingState] = useState<FindSession | null>(null);
  const findRef = useRef<FindState | null>(null);
  const setFind = useCallback((f: FindSession | null) => {
    findRef.current = f?.find ?? null;
    setFindingState(f);
  }, []);
  const openFind = useCallback(
    (replace: boolean) =>
      setFindingState((f) => {
        // Words selected are what is looked for, as a word processor's find starts (plain text on one line only).
        const state = viewRef.current?.state;
        const selected = state && !state.empty && !state.selection.node ? state.text.slice(state.from, state.to) : "";
        const query = selected && selected.length <= 100 && !/[\n#[\]*_\\$`<@=]/.test(selected) ? selected : null;
        const next: FindSession = {
          find:
            query !== null
              ? { query, options: f?.find.options ?? {}, current: state?.from ?? null }
              : (f?.find ?? { query: "", options: {}, current: null }),
          replace: !latest.current.readOnly && (replace || (f?.replace ?? false)),
          opened: (f?.opened ?? 0) + 1,
        };
        findRef.current = next.find;
        return next;
      }),
    [],
  );
  const closeFind = useCallback(() => {
    setFind(null);
    viewRef.current?.focus();
  }, [setFind]);
  const [zoom, setZoomState] = useState<Zoom>(layout === "fit-width" ? "fit" : 1);
  // A new `layout` is a new zoom: the pages are laid out again, the document isn't opened again.
  const firstLayout = useRef(layout);
  useEffect(() => {
    if (layout === firstLayout.current) return;
    firstLayout.current = layout;
    setZoomState(layout === "fit-width" ? "fit" : 1);
  }, [layout]);
  /** The paint format brush: the format it carries, and whether it stays after a use. */
  const [paint, setPaint] = useState<{ format: TextFormat; sticky: boolean } | null>(null);
  /** The format Ctrl+Alt+C copied, for Ctrl+Alt+V. */
  const copiedFormat = useRef<TextFormat | null>(null);
  const [printing, setPrinting] = useState(false);
  /** Files the editor added (uploaded images), sent with the document's own. */
  const added = useRef<FileDelta>({});
  /**
   * Images on their way to `uploadImage`, by their temporary path, and those it uploaded, by their
   * URL's key: the document has them from the file, so it shows them at once and fetches nothing.
   */
  const held = useRef<FileDelta>({});
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadIds = useRef(0);
  /** What the last upload came to, for a screen reader; a failure's message, shown. */
  const [uploadSaid, setUploadSaid] = useState("");
  const [uploadFailed, setUploadFailed] = useState<string | null>(null);
  const docRef = useRef<EngineDocument | null>(null);
  const keepsFiles = !!options.onFilesChange || !!options.uploadImage;
  /** What the chrome's keys do, as of the latest render. */
  const tools = useRef({
    find: openFind,
    print: () => {},
    painting: false,
    dropPaint: () => {},
    addImages: null as ((files: File[], at?: number) => void) | null,
  });
  const engineProp = options.engine ?? defaults.engine;

  // Files, inputs and the source change the open document instead (below); plugins and
  // `resolveImage` are read through `opened` (their keys and presence say when to reopen).
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const engine = engineProp ?? acquireEngine();
    const shared = !engineProp;
    let document: EngineDocument | null = null;
    let mounted: EditorView | null = null;
    const { plugins, editorPlugins: extra } = opened.current;
    const given = [
      ...basicPlugins,
      ...plugins.map(fromTypstreamPlugin).filter((p): p is EditorPlugin => p !== null),
      ...(extra ?? []),
    ];
    const fields = given.flatMap((p) => [...(p.toolbar ?? []), ...(p.floating ?? [])]).filter((i) => i.prompt);
    // The chrome's own keys, before the plugins': what opens or moves in the toolbars and menus.
    const chrome: EditorPlugin = {
      key: "typst-editor-chrome",
      priority: 1000,
      // `/` where a word could start opens the insert menu at the caret; the `/` is typed all the same.
      handleTextInput: (state, text) => {
        if (text === "/" && !latest.current.readOnly) setSlash(slashSession(state));
        return null;
      },
      handleKeyDown: (view, e) => {
        // Google Docs' keys for its tools: search, print, the paint format brush, the font size.
        if (matchesShortcut("Mod-f", e, APPLE) || matchesShortcut(REPLACE_KEY, e, APPLE)) {
          tools.current.find(matchesShortcut(REPLACE_KEY, e, APPLE));
          return true;
        }
        if (matchesShortcut("Mod-p", e, APPLE)) {
          tools.current.print();
          return true;
        }
        if (matchesShortcut("Mod-Alt-c", e, APPLE)) {
          copiedFormat.current = formatAt(view.state, view.schema);
          return true;
        }
        if (latest.current.readOnly) return false;
        if (e.key === "Escape" && tools.current.painting) {
          tools.current.dropPaint();
          return true;
        }
        if (matchesShortcut("Mod-Alt-v", e, APPLE)) {
          if (copiedFormat.current) view.run(applyFormat(copiedFormat.current));
          return true;
        }
        if (matchesShortcut("Mod-Shift-.", e, APPLE) || matchesShortcut("Mod-Shift-,", e, APPLE)) {
          return stepFontSize(view, matchesShortcut("Mod-Shift-.", e, APPLE) ? 1 : -1);
        }
        if (slashKeys.current?.(e)) return true;
        // WAI-ARIA's key to a toolbar from what it formats.
        if (matchesShortcut("Alt-F10", e, APPLE)) return focusToolbar(view);
        // A field's shortcut (the link's, Ctrl+K): the field opens where what is typed in it would go (a
        // selection, a link, the word at the caret, as its button links it), not on an empty line.
        const field = fields.find((i) => i.shortcut && matchesShortcut(i.shortcut, e, APPLE));
        if (!field?.prompt) return false;
        const { state, schema } = view;
        const takes =
          field.prompt.value(state, schema) !== null || field.prompt.apply("https://typst.app")(state, schema) !== null;
        if (!state.selection.node && takes) openPrompt(view, field.key);
        // Taken either way: the browser's own Ctrl+K would take the keys out of the document.
        return true;
      },
    };
    // The find bar's matches, highlighted on the pages.
    const highlights: EditorPlugin = {
      key: "typst-editor-find",
      decorations: (state, schema) => {
        const find = findRef.current;
        if (!find?.query) return [];
        return matchesIn(state, schema, find).map((m) => ({
          from: m.from,
          to: m.to,
          class: m.from === find.current ? "typstream-find-current" : "typstream-find-match",
        }));
      },
    };
    // An image pasted (a screenshot, a picture copied from a page) goes in as one uploaded from the toolbar.
    const pasted: EditorPlugin = {
      key: "typst-editor-images",
      handlePaste: (_view, data) => {
        const images = imageFiles(data);
        const add = tools.current.addImages;
        if (images.length === 0 || !add) return false;
        add(images);
        return true;
      },
    };
    const editorPlugins = [chrome, pasted, ...given, highlights];
    const images = !!opened.current.resolveImage;
    // Typst's parser (the commands' syntax tree) loads once, a few tens of KB.
    loadSyntax()
      .then(() => {
        if (cancelled) return;
        // The editor's text: what it last reported, or the source given since.
        const source = emitted.current;
        document = engine.open({
          target: "paged",
          pageFormat: "drawing",
          positions: true,
          text: source,
          files: { ...files, ...added.current, ...held.current },
          ...(Object.keys(allInputs).length ? { inputs: allInputs } : {}),
          ...(plugins.length ? { plugins } : {}),
          ...(fullPreamble ? { preamble: fullPreamble } : {}),
          ...(images
            ? {
                resolveImage: ((path, o) => opened.current.resolveImage?.(path, o) ?? null) satisfies ImageResolver,
              }
            : {}),
        });
        mounted = createEditor(el, {
          doc: document,
          text: source,
          plugins: editorPlugins,
          // Fixed pages, which the zoom scales (Fit: the editor's width).
          layout: "fixed",
          readOnly: latest.current.readOnly,
          placeholder: latest.current.placeholder ?? "Write something, or press / to insert",
          onChange: (text) => {
            emitted.current = text;
            // The app may render with any of these before the last: none of them is from outside.
            recent.current.push(text);
            if (recent.current.length > 64) recent.current.shift();
            latest.current.onChange?.(text);
          },
        });
        emitted.current = source;
        docRef.current = document;
        setDoc(document);
        setView(mounted);
        latest.current.onReady?.(mounted);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailed(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      mounted?.destroy();
      document?.dispose();
      docRef.current = null;
      setSlash(null);
      setView(null);
      setDoc(null);
      if (shared) releaseEngine();
    };
  }, [engineProp, pluginKeys, editorPluginKeys, fullPreamble, !!resolveImage]);

  // A source from outside (an AI edit, a reload): one edit. Not one the editor itself reported a
  // moment ago: two changes in one render (a key, then a word quoted in a formula) reach the app
  // one after the other, and its render with the first must not undo the second.
  useEffect(() => {
    if (!view) return;
    if (options.source === emitted.current) {
      // The app has caught up: an earlier text coming back after this is from outside (its own
      // "Discard changes" to what the document was before the last keys).
      recent.current = [];
      return;
    }
    if (recent.current.includes(options.source)) return;
    emitted.current = options.source;
    recent.current = [];
    view.setText(options.source);
  }, [view, options.source]);
  // The highlights follow the find bar's search (they are drawn from a ref the state doesn't hold).
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn again when the search changes
  useEffect(() => {
    view?.redraw();
  }, [view, finding]);
  // Inputs the same as the document's change nothing (a switch turned off leaves none at all).
  useEffect(() => {
    doc?.setInputs(allInputs);
  }, [doc, allInputs]);
  // Files as they change: a record made again on every render (a provider's merge) with the same
  // files would recompile the document for nothing.
  const sentFiles = useRef<FileDelta | undefined>(undefined);
  useEffect(() => {
    if (!doc || !files || sameFiles(sentFiles.current, files)) return;
    sentFiles.current = files;
    doc.setFiles(files);
  }, [doc, files]);

  // Focus once the first pages are laid out.
  const autoFocus = !!options.autoFocus;
  useEffect(() => {
    if (!autoFocus || !view) return;
    if (view.layout) return view.focus();
    const off = view.subscribe(() => {
      if (!view.layout) return;
      off();
      view.focus();
    });
    return off;
  }, [autoFocus, view]);

  // A menu, popover or form closed (Escape, an item chosen): the keyboard goes back to the
  // document, not to the page's body, where keys would do nothing.
  useEffect(() => {
    if (!view) return;
    const docEl = view.element.ownerDocument;
    let ours = false;
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as Element | null;
      // A menu's, popover's or panel's control (not the document itself, nor anything else on the page).
      ours = !!t?.closest?.(`${SEL.chrome}, ${SEL.toolbar}`) && !t?.closest?.(".typstream-editor");
    };
    const onFocusOut = () => {
      setTimeout(() => {
        const active = docEl.activeElement;
        if (ours && (!active || active === docEl.body)) view.focus();
      }, 0);
    };
    docEl.addEventListener("focusin", onFocusIn);
    docEl.addEventListener("focusout", onFocusOut);
    return () => {
      docEl.removeEventListener("focusin", onFocusIn);
      docEl.removeEventListener("focusout", onFocusOut);
    };
  }, [view]);

  const closeSlash = useCallback(() => setSlash(null), []);

  // The paint format brush, once picked up: a selection made with the pointer (or a click on a word)
  // gets its format, and the brush goes down unless it was picked up to keep (a double click).
  useEffect(() => {
    if (!view || !paint) return;
    const win = view.element.ownerDocument.defaultView as Window;
    const up = (e: PointerEvent) => {
      if (e.button !== 0 || !view.element.contains(e.target as Node)) return;
      // After the editor's own handlers have set the selection.
      win.setTimeout(() => {
        view.run(applyFormat(paint.format));
        if (!paint.sticky) setPaint(null);
      }, 0);
    };
    win.addEventListener("pointerup", up, true);
    return () => win.removeEventListener("pointerup", up, true);
  }, [view, paint]);

  const print = useCallback(() => {
    if (!doc || printing) return;
    setPrinting(true);
    doc
      .exportPdf()
      .then((bytes) => printPdf(bytes, (host.current ?? document.body).ownerDocument))
      .catch((error: unknown) => setFailed(`couldn't print: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => setPrinting(false));
  }, [doc, printing]);

  /**
   * Inserts an image at the caret: in the text where the caret is in some (as a word processor puts
   * one in its line), on a line of its own from an empty line.
   */
  const insertImage = useCallback(
    (path: string) => {
      if (!view) return;
      const { text, selection } = view.state;
      const at = selection.head;
      const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, (text.indexOf("\n", at) + 1 || text.length + 1) - 1);
      const call = imageCall(path);
      // An empty line is written `~` (EMPTY_LINE).
      view.run(line.trim() === "" || line.trim() === "~" ? insertBlock(call) : insertInline(call));
      view.focus();
    },
    [view],
  );
  /**
   * Adds image files at the caret (or at `at`, where they were dropped), one after the other: to the
   * app's storage through `uploadImage`, else into the document's files for `onFilesChange`.
   */
  const addImages = useCallback(
    (images: File[], at?: number) => {
      const v = viewRef.current;
      if (!v || images.length === 0) return;
      if (at !== undefined) v.select({ anchor: at, head: at });
      // Read in order, inserted in order: each after the one before.
      let chain = Promise.resolve();
      for (const file of images)
        chain = chain.then(() =>
          file.arrayBuffer().then((buffer) => {
            const view = viewRef.current;
            const document = docRef.current;
            if (!view || !document) return;
            const bytes = new Uint8Array(buffer);
            const taken = { ...files, ...added.current, ...held.current };
            const name = fileName(file.name);
            let path = `images/${name}`;
            for (let i = 2; path in taken || view.state.text.includes(typstString(path)); i++)
              path = `images/${name.replace(/(\.[^.]+)$/, `-${i}$1`)}`;
            const upload = latest.current.uploadImage;
            if (!upload) {
              added.current = { ...added.current, [path]: bytes };
              document.setFiles({ [path]: bytes });
              latest.current.onFilesChange?.(added.current);
              insertImage(path);
              return;
            }
            held.current = { ...held.current, [path]: bytes };
            document.setFiles({ [path]: bytes });
            insertImage(path);
            const id = ++uploadIds.current;
            setUploads((u) => [...u, { id, path, name: file.name }]);
            setUploadFailed(null);
            const done = () => {
              const { [path]: _, ...rest } = held.current;
              held.current = rest;
              setUploads((u) => u.filter((x) => x.id !== id));
            };
            Promise.resolve()
              .then(() => upload(file))
              .then(
                (url) => {
                  if (typeof url !== "string" || url === "") throw new Error("the upload gave no URL");
                  done();
                  // The URL's file is this one: the document shows it without fetching it again.
                  const key = fileKeyOf(url);
                  held.current = { ...held.current, [key]: bytes };
                  docRef.current?.setFiles({ [key]: bytes, [path]: null });
                  viewRef.current?.rewrite((text) => withUrl(text, path, url));
                  setUploadSaid(`${file.name} uploaded`);
                },
                (error: unknown) => {
                  done();
                  docRef.current?.setFiles({ [path]: null });
                  viewRef.current?.rewrite((text) => withoutImage(text, path));
                  const reason = error instanceof Error ? error.message : String(error);
                  const message = `Couldn't upload ${file.name}${reason ? `: ${reason}` : ""}`;
                  setUploadFailed(message);
                  setUploadSaid(message);
                },
              );
          }),
        );
    },
    [files, insertImage],
  );
  // The app hears how many are on their way, so it can wait to save.
  const uploadCount = uploads.length;
  const reported = useRef(0);
  // As the veils go, not an effect later.
  useLayoutEffect(() => {
    if (uploadCount === reported.current) return;
    reported.current = uploadCount;
    latest.current.onUploadingChange?.(uploadCount);
  }, [uploadCount]);
  // Images dropped on the pages go in where they were dropped.
  useEffect(() => {
    const el = host.current;
    if (!view || !el) return;
    const images = (e: DragEvent) => !!tools.current.addImages && !!e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (!images(e) || latest.current.readOnly) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const drop = (e: DragEvent) => {
      if (!images(e) || latest.current.readOnly) return;
      const files = imageFiles(e.dataTransfer);
      if (files.length === 0) return;
      e.preventDefault();
      view.focus();
      tools.current.addImages?.(files, view.offsetAt(e.clientX, e.clientY) ?? undefined);
    };
    el.addEventListener("dragover", over);
    el.addEventListener("drop", drop);
    return () => {
      el.removeEventListener("dragover", over);
      el.removeEventListener("drop", drop);
    };
  }, [view]);

  const dismissUploadError = useCallback(() => {
    setUploadFailed(null);
    viewRef.current?.focus();
  }, []);
  const setZoom = useCallback((z: Zoom) => {
    setZoomState(z);
    viewRef.current?.focus();
  }, []);
  const togglePaint = useCallback((sticky: boolean) => {
    const v = viewRef.current;
    if (!v) return;
    setPaint((p) => (p && !sticky ? null : { format: formatAt(v.state, v.schema), sticky }));
    v.focus();
  }, []);
  const focus = useCallback(() => viewRef.current?.focus(), []);
  tools.current = {
    find: openFind,
    print,
    painting: !!paint,
    dropPaint: () => setPaint(null),
    addImages: keepsFiles && !readOnly ? addImages : null,
  };
  const uploadImage = useMemo(
    () => (keepsFiles && !readOnly ? (file: File) => addImages([file]) : null),
    [keepsFiles, readOnly, addImages],
  );
  const imageByUrl = resolveImage && !readOnly ? insertImage : null;
  const switches = useMemo<EditorSwitch[]>(
    () =>
      (view?.plugins ?? []).flatMap((p) =>
        (p.switches ?? []).map((s) => {
          const value = s.value ?? "true";
          const active = allInputs[s.input] === value;
          return {
            input: s.input,
            label: s.label,
            ...(s.icon ? { icon: s.icon } : {}),
            active,
            toggle: () => onSwitch(s.input, !active, value),
          };
        }),
      ),
    [view, allInputs, onSwitch],
  );
  const rootProps = useMemo<EditorRootProps>(() => ({ "data-typst-editor": "", onMouseDown: keepKeys }), []);
  const paintState = useMemo(() => (paint ? { sticky: paint.sticky } : null), [paint]);

  // One object while nothing in it changes: what reads it from context renders again only then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: its fields are its dependencies
  return useMemo<TypstEditorController>(
    () => ({
      view,
      document: doc,
      error: failed,
      readOnly,
      pagesRef: host,
      rootProps,
      focus,
      zoom,
      setZoom,
      paint: paintState,
      togglePaint,
      print,
      printing,
      find: finding,
      openFind,
      setFind,
      closeFind,
      slash,
      closeSlash,
      slashKeys,
      uploads,
      uploadStatus: uploadSaid,
      uploadError: uploadFailed,
      dismissUploadError,
      uploadImage,
      imageByUrl,
      inputs: allInputs,
      switches,
    }),
    [
      view,
      doc,
      failed,
      readOnly,
      host,
      rootProps,
      focus,
      zoom,
      setZoom,
      paintState,
      togglePaint,
      print,
      printing,
      finding,
      openFind,
      setFind,
      closeFind,
      slash,
      closeSlash,
      slashKeys,
      uploads,
      uploadSaid,
      uploadFailed,
      dismissUploadError,
      uploadImage,
      imageByUrl,
      allInputs,
      switches,
    ],
  );
};

/**
 * A press on a toolbar that isn't on a field (a greyed button, the room between its controls), or
 * on the room around the pages, leaves the keys where they are: the document keeps its caret.
 */
const keepKeys = (e: ReactMouseEvent<HTMLElement>) => {
  const target = e.target as Element;
  // A popover's presses come here too, through React's tree: those are its own.
  if (!e.currentTarget.contains(target)) return;
  const bar = target.closest(SEL.toolbar);
  if (bar ? target.closest("input, textarea, select") : target !== e.currentTarget && !target.matches(SEL.pages))
    return;
  e.preventDefault();
};

/** Whether two files records hold the same files (by path and content). */
const sameFiles = (a: FileDelta | undefined, b: FileDelta): boolean => {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
};

/** Prints `bytes` (a PDF) from a frame of its own, or opens it where a frame can't print one (Safari). @beta */
export const printPdf = (bytes: Uint8Array, doc: Document = document): void => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const win = doc.defaultView as Window;
  const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(win.navigator.userAgent);
  if (safari) {
    win.open(url, "_blank", "noopener");
    win.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const frame = doc.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  frame.src = url;
  frame.addEventListener("load", () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {
      win.open(url, "_blank", "noopener");
    }
    // The print dialog holds the frame while it is open: removed well after.
    win.setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  });
  doc.body.append(frame);
};
