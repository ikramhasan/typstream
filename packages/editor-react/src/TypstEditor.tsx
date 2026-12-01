// <TypstEditor>: a Typst document edited on its own pages (#36). It opens the document as
// <Typstream> does (the provider's engine and settings, the plugins' files, packages and
// preambles, a template), shows its pages as the page view does, and puts @typstream/editor-core's
// editor on them, with Plate's chrome around it: the fixed toolbar, the floating toolbar over a
// selection, the insert and slash menus, and bars over components (settings, table rows and
// columns, an equation's formula).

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
  type CSSProperties,
  forwardRef,
  memo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useViewFrame } from "./hooks";
import { SlashMenu, type SlashSession, slashSession } from "./insert";
import { ComponentBar, EquationPanel } from "./panels";
import { paneOf } from "./place";
import { ensureEditorStyles } from "./styles";
import { FixedToolbar, FloatingToolbar, openPrompt, Switches, type ToolbarLayout } from "./toolbar";
import { FindBar, type FindState, matchesIn, printPdf, stepFontSize, type ToolbarActions, type Zoom } from "./tools";
import { APPLE, Bounds, REPLACE_KEY } from "./ui";
import {
  fileKeyOf,
  imageCall,
  imageFiles,
  type Upload,
  UploadError,
  UploadStatus,
  UploadVeils,
  withoutImage,
  withUrl,
} from "./uploads";

/** Props of {@link TypstEditor}. @beta */
export interface TypstEditorProps {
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
   * `fit-width`, as wide as the editor (the zoom menu's Fit). The zoom menu changes it.
   */
  layout?: "fixed" | "fit-width";
  /** Show the fixed toolbar (default true). */
  toolbar?: boolean;
  /**
   * Which controls the fixed toolbar shows, in which groups and order: a layout (groups of keys), or
   * a function from the default layout to yours, so new controls keep coming in. Keys it doesn't name
   * are left out. Default: Google Docs' layout, every control.
   * @example Without print and paint format, bold, italic and underline first:
   * ```tsx
   * toolbarItems={(groups) => [
   *   ["strong", "emph", "underline"],
   *   ...groups.map((g) => g.filter((k) => !["print", "paint", "strong", "emph", "underline"].includes(k))),
   * ]}
   * ```
   */
  toolbarItems?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout);
  /** Show the floating toolbar over a selection (default true). */
  floatingToolbar?: boolean;
  /** At the fixed toolbar's end: the app's own buttons (Done, Save). */
  toolbarEnd?: ReactNode;
  /** At the floating toolbar's start (an "Ask AI" button), given the editor. */
  floatingStart?: (view: EditorView) => ReactNode;
  /** Focus the document once it is laid out. */
  autoFocus?: boolean;
  /** Read-only: select and copy, no changes. */
  readOnly?: boolean;
  /** Shown at the caret while the document is empty. Default: `Write something, or press / to insert`. */
  placeholder?: string;
  /** Class of the root element. */
  className?: string;
  /** Style of the root element. */
  style?: CSSProperties;
  /** Called once the editor is mounted, with its view (commands, selection, history). */
  onReady?: (view: EditorView) => void;
}

/** What a ref to {@link TypstEditor} holds. @beta */
export interface TypstEditorHandle {
  /** The editor, once mounted. */
  readonly view: EditorView | null;
  /** The engine document the editor compiles. */
  readonly document: EngineDocument | null;
  /** Focuses the document. */
  focus(): void;
}

const NO_PLUGINS: readonly TypstreamPlugin[] = [];
const NO_EDITOR_PLUGINS: readonly EditorPlugin[] = [];

/** A list of plugins as a key that changes only when their keys do. */
const keysOf = (plugins: readonly { key: string }[]): string => plugins.map((p) => p.key).join("\u0000");

/** Where the open slash menu takes the document's keys (Up, Down, Enter, Escape). */
type SlashKeys = RefObject<((event: KeyboardEvent) => boolean) | null>;

/** The find bar, while it is open. */
interface Finding {
  find: FindState;
  replace: boolean;
  /** Opened again (Ctrl+F while open): its field takes the keys again. */
  opened: number;
}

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

/** The editor's chrome: toolbars and panels, following the view on their own (the root doesn't re-render). */
const Chrome = memo(function Chrome({
  view,
  props,
  slash,
  slashKeys,
  closeSlash,
  finding,
  setFinding,
  uploads,
  uploadSaid,
  uploadFailed,
  dismissUpload,
}: {
  view: EditorView;
  props: TypstEditorProps;
  slash: SlashSession | null;
  slashKeys: SlashKeys;
  closeSlash: () => void;
  finding: Finding | null;
  setFinding: (f: Finding | null) => void;
  uploads: readonly Upload[];
  uploadSaid: string;
  uploadFailed: string | null;
  dismissUpload: () => void;
}) {
  useViewFrame(view);
  return (
    <>
      <UploadVeils view={view} uploads={uploads} />
      <UploadStatus uploads={uploads} said={uploadSaid} />
      {uploadFailed && <UploadError view={view} message={uploadFailed} onClose={dismissUpload} />}
      {finding && (
        <FindBar
          key={finding.opened}
          view={view}
          find={finding.find}
          setFind={(find) => setFinding({ ...finding, find })}
          replace={finding.replace && !props.readOnly}
          setReplace={(replace) => setFinding({ ...finding, replace })}
          onClose={() => {
            setFinding(null);
            view.focus();
          }}
        />
      )}
      {!props.readOnly && (
        <>
          {/* Before the floating toolbar, which keeps clear of it. */}
          <ComponentBar view={view} />
          {props.floatingToolbar !== false && <FloatingToolbar view={view} extra={props.floatingStart?.(view)} />}
          <EquationPanel view={view} />
          {slash && <SlashMenu view={view} session={slash} keys={slashKeys} onClose={closeSlash} />}
        </>
      )}
    </>
  );
});

/**
 * The typstream editor: `source` shown as its pages and edited on them.
 * @beta
 */
export const TypstEditor = forwardRef<TypstEditorHandle, TypstEditorProps>(function TypstEditor(props, ref) {
  const defaults = useTypstreamDefaults();
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  viewRef.current = view;
  const [doc, setDoc] = useState<EngineDocument | null>(null);
  const [slash, setSlash] = useState<SlashSession | null>(null);
  const slashKeys: SlashKeys = useRef(null);
  const [failed, setFailed] = useState<string | null>(null);
  const plugins = props.plugins ?? defaults.plugins ?? NO_PLUGINS;
  const template = props.template ?? defaults.template;
  const preamble = props.preamble ?? defaults.preamble;
  const inputs = props.inputs ?? defaults.inputs;
  const files = props.files ?? defaults.files;
  const resolveImage = props.resolveImage ?? defaults.resolveImage;
  const layout = props.layout ?? (defaults.layout === "fit-width" ? "fit-width" : "fixed");
  const latest = useRef(props);
  latest.current = props;
  /** The source the editor last reported, so the prop echoing it back changes nothing. */
  const emitted = useRef(props.source);
  /** The sources reported lately, newest last. */
  const recent = useRef<string[]>([]);

  // The document opens again when what it is opened with changes: its engine, plugins (by key, so
  // arrays written inline don't reopen it on every render), preamble. Opening again drops the
  // caret and the history; the text is kept.
  const pluginKeys = keysOf(plugins);
  const editorPluginKeys = keysOf(props.editorPlugins ?? NO_EDITOR_PLUGINS);
  const opened = useRef({ plugins, editorPlugins: props.editorPlugins, resolveImage });
  opened.current = { plugins, editorPlugins: props.editorPlugins, resolveImage };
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
  const onSwitch = (input: string, on: boolean, value: string) =>
    setSwitched((before) => {
      const next = { ...before };
      if (on) next[input] = value;
      else if ({ ...templateSpec?.inputs, ...inputs }[input] === value) next[input] = "";
      else delete next[input];
      return next;
    });
  // The find bar; its search, read by the highlights it draws on the pages.
  const [finding, setFindingState] = useState<Finding | null>(null);
  const findRef = useRef<FindState | null>(null);
  const setFinding = useCallback((f: Finding | null) => {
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
        const next: Finding = {
          find:
            query !== null
              ? { query, options: f?.find.options ?? {}, current: state?.from ?? null }
              : (f?.find ?? { query: "", options: {}, current: null }),
          replace: replace || (f?.replace ?? false),
          opened: (f?.opened ?? 0) + 1,
        };
        findRef.current = next.find;
        return next;
      }),
    [],
  );
  const [zoom, setZoom] = useState<Zoom>(layout === "fit-width" ? "fit" : 1);
  // A new `layout` is a new zoom: the pages are laid out again, the document isn't opened again.
  const firstLayout = useRef(layout);
  useEffect(() => {
    if (layout === firstLayout.current) return;
    firstLayout.current = layout;
    setZoom(layout === "fit-width" ? "fit" : 1);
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
  /** What the chrome's keys do, as of the latest render. */
  const tools = useRef({
    find: openFind,
    print: () => {},
    painting: false,
    dropPaint: () => {},
    addImages: null as ((files: File[], at?: number) => void) | null,
  });
  const engineProp = props.engine ?? defaults.engine;

  useLayoutEffect(() => {
    if (host.current) ensureEditorStyles(host.current.ownerDocument);
  }, []);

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
      key: "tse-chrome",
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
        if (matchesShortcut("Alt-F10", e, APPLE)) {
          const root = view.element.closest(".tse-root");
          const first = root?.querySelector<HTMLElement>(".tse-fixed-items button:not(:disabled)");
          first?.focus();
          return !!first;
        }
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
      key: "tse-find",
      decorations: (state, schema) => {
        const find = findRef.current;
        if (!find?.query) return [];
        return matchesIn(state, schema, find).map((m) => ({
          from: m.from,
          to: m.to,
          class: m.from === find.current ? "tse-find-current" : "tse-find-match",
        }));
      },
    };
    // An image pasted (a screenshot, a picture copied from a page) goes in as one uploaded from the toolbar.
    const pasted: EditorPlugin = {
      key: "tse-images",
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
    if (props.source === emitted.current) {
      // The app has caught up: an earlier text coming back after this is from outside (its own
      // "Discard changes" to what the document was before the last keys).
      recent.current = [];
      return;
    }
    if (recent.current.includes(props.source)) return;
    emitted.current = props.source;
    recent.current = [];
    view.setText(props.source);
  }, [view, props.source]);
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
  const autoFocus = !!props.autoFocus;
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
      ours = !!t?.closest?.(".tse-layer, .tse-toolbar") && !t?.closest?.(".typstream-editor");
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
  useEffect(() => {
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

  const keepsFiles = !!props.onFilesChange || !!props.uploadImage;
  const dismissUpload = useCallback(() => {
    setUploadFailed(null);
    viewRef.current?.focus();
  }, []);
  const actions = useMemo<ToolbarActions>(
    () => ({
      find: openFind,
      print,
      printing,
      zoom,
      setZoom: (z) => {
        setZoom(z);
        view?.focus();
      },
      paint: paint ? { sticky: paint.sticky } : null,
      togglePaint: (sticky) => {
        if (!view) return;
        setPaint((p) => (p && !sticky ? null : { format: formatAt(view.state, view.schema), sticky }));
        view.focus();
      },
      // Only where the app keeps the files: the source names them, and without them the picture is gone elsewhere.
      uploadImage: keepsFiles ? (file: File) => addImages([file]) : null,
      imageByUrl: resolveImage ? insertImage : null,
      layout: props.toolbarItems,
    }),
    [
      openFind,
      print,
      printing,
      zoom,
      paint,
      view,
      addImages,
      insertImage,
      resolveImage,
      keepsFiles,
      props.toolbarItems,
    ],
  );
  tools.current = {
    find: openFind,
    print,
    painting: !!paint,
    dropPaint: () => setPaint(null),
    addImages: keepsFiles && !props.readOnly ? addImages : null,
  };

  useImperativeHandle(ref, () => ({ view, document: doc, focus: () => view?.focus() }), [view, doc]);

  // Menus, popovers and forms stay inside the editor's pane, however narrow it is.
  const bounds = useCallback(() => (view ? paneOf(view) : null), [view]);

  const className = props.className ? `tse-root ${props.className}` : "tse-root";
  // The pages' zoom: a factor of their size (the page view's `--typstream-zoom`), or their width the editor's.
  const style =
    zoom === 1 ? props.style : ({ ...props.style, "--typstream-zoom": zoom === "fit" ? 1 : zoom } as CSSProperties);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps the focus where it is
    <div
      className={className}
      style={style}
      data-layout={layout}
      data-zoom={zoom === 1 ? undefined : String(zoom)}
      data-painting={paint ? "" : undefined}
      onMouseDown={keepKeys}
    >
      <Bounds.Provider value={bounds}>
        {view && props.toolbar !== false && !props.readOnly && (
          <FixedToolbar
            view={view}
            actions={actions}
            end={
              view.plugins.some((p) => p.switches?.length) ? (
                <>
                  <Switches view={view} inputs={allInputs} onChange={onSwitch} />
                  {props.toolbarEnd}
                </>
              ) : (
                props.toolbarEnd
              )
            }
          />
        )}
        {!view && props.toolbar !== false && !props.readOnly && (
          <div className="tse-toolbar tse-fixed" aria-hidden="true" style={{ minHeight: 40 }} />
        )}
        <div ref={host} className="tse-pages" />
        {failed && (
          <p className="tse-status" role="alert">
            The editor couldn't start: {failed}
          </p>
        )}
        {view && (
          <Chrome
            view={view}
            props={props}
            slash={slash}
            slashKeys={slashKeys}
            closeSlash={closeSlash}
            finding={finding}
            setFinding={setFinding}
            uploads={uploads}
            uploadSaid={uploadSaid}
            uploadFailed={uploadFailed}
            dismissUpload={dismissUpload}
          />
        )}
      </Bounds.Provider>
    </div>
  );
});

/**
 * A press on the toolbar that isn't on a field (a greyed button, the room between its controls), or
 * on the room around the pages, leaves the keys where they are: the document keeps its caret.
 */
const keepKeys = (e: ReactMouseEvent<HTMLDivElement>) => {
  const target = e.target as Element;
  // A popover's presses come here too, through React's tree: those are its own.
  if (!e.currentTarget.contains(target)) return;
  const bar = target.closest(".tse-toolbar");
  if (bar ? target.closest("input, textarea, select") : target !== e.currentTarget && !target.matches(".tse-pages"))
    return;
  e.preventDefault();
};

/** Whether two files records hold the same files (by path and content). */
const sameFiles = (a: FileDelta | undefined, b: FileDelta): boolean => {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
};
