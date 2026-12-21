// Toolbars without their markup, composed as Plate's are: a toolbar is JSX, its groups
// (`useToolbarGroup`) and its buttons (`useToolbarItem`, `useMarkToolbarButton`,
// `useCommandButton`, `useHistoryButton`) read the editor from context and render again only when
// what they show changes. The fixed toolbar (`useFixedToolbar`) keeps its groups on one row: those
// that don't fit go, least used first, into a ⋮ menu (`useOverflowMenu`). A WAI-ARIA toolbar: one Tab
// stop, the arrows between its controls, Escape back to the document, Alt+F10 to it from the document.

import {
  basicPlugins,
  type EditorCommand,
  type EditorState,
  type EditorView,
  isMarked,
  type ToolbarItem,
  toggleMark,
} from "@typstream/editor-core";
import {
  type CSSProperties,
  createContext,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useEditorSelector, useReadyView } from "./context";
import { useEditorFrame } from "./hooks";
import { SEL } from "./keys";
import { type Box, componentBarBox, onBarMoved, overlaps, paneOf } from "./place";
import { laidOutText, stepFontSize } from "./size";

// ---------------------------------------------------------------------------
// Items and buttons

const runnable = new WeakMap<EditorState, Map<ToolbarItem, boolean>>();

/**
 * Whether an item does anything at the view's state: what its `enabled` says, else whether its
 * command applies (Align in a list item doesn't). Worked out once per state.
 * @beta
 */
export const canRun = (view: EditorView, item: ToolbarItem): boolean => {
  const { state, schema } = view;
  let known = runnable.get(state);
  if (!known) {
    known = new Map();
    runnable.set(state, known);
  }
  let can = known.get(item);
  if (can === undefined) {
    can = item.enabled ? item.enabled(state, schema) : item.run ? item.run(state, schema) !== null : false;
    known.set(item, can);
  }
  return can;
};

/** Groups in the order Google Docs' toolbar has them (Word's ribbon's after); a plugin's own come after. @beta */
export const TOOLBAR_ORDER: readonly string[] = [
  "add",
  "tools",
  "zoom",
  "styles",
  "block",
  "font",
  "size",
  "marks",
  "color",
  "insert",
  "align",
  "list",
  "indent",
  "clear",
  "case",
  "sort",
  "script",
];

/** Items in their groups (`ToolbarItem.group`, else their own), the groups in `order`. @beta */
export const groupItems = (
  items: readonly ToolbarItem[],
  order: readonly string[] = TOOLBAR_ORDER,
): ToolbarItem[][] => {
  const groups = new Map<string, ToolbarItem[]>();
  for (const item of items) {
    const g = item.group ?? item.key;
    if (!groups.has(g)) groups.set(g, []);
    (groups.get(g) as ToolbarItem[]).push(item);
  }
  const rank = (g: string) => {
    const i = order.indexOf(g);
    return i < 0 ? order.length : i;
  };
  return [...groups.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([, v]) => v);
};

/**
 * A plugin's toolbar or floating item by its key (`"strong"`, `"align"`, `"link"`), or an entry of
 * one's menu (`"align-center"`, `"case-upper"`) for a button of its own; `null` for none.
 * @beta
 */
export const findToolbarItem = (view: EditorView, key: string): ToolbarItem | null => {
  const all = view.plugins.flatMap((p) => [...(p.toolbar ?? []), ...(p.floating ?? [])]);
  return all.find((i) => i.key === key) ?? all.flatMap((i) => i.items ?? []).find((i) => i.key === key) ?? null;
};

/** A picker's value, else for a font or size picker what the pages have at the selection (Typst's, a template's). */
const shownOf = (view: EditorView, item: ToolbarItem): string | null => {
  const value = item.picker?.value(view.state, view.schema) ?? item.prompt?.value(view.state, view.schema) ?? null;
  if (value !== null || (item.picker?.kind !== "font" && item.picker?.kind !== "size")) return value;
  const text = laidOutText(view);
  return (item.picker.kind === "font" ? text?.font : text?.size != null ? `${text.size}pt` : null) ?? null;
};

/** What an item shows at the selection, as a string: an item's button renders again only when it changes. */
const signature = (view: EditorView, item: ToolbarItem | null): string => {
  if (!item) return "";
  const { state, schema } = view;
  const parts: unknown[] = [!!state.selection.node];
  if (item.prompt) parts.push(item.prompt.value(state, schema));
  else if (item.picker) parts.push(item.picker.value(state, schema), shownOf(view, item));
  else if (item.items) {
    parts.push(item.current?.(state, schema) ?? null);
    for (const i of item.items) parts.push(i.active?.(state, schema) ?? null, canRun(view, i));
  } else parts.push(item.active?.(state, schema) ?? null, canRun(view, item));
  return JSON.stringify(parts);
};

/** An entry of a menu item (`ToolbarItem.items`) at the selection. @beta */
export interface ToolbarItemEntry {
  /** The entry, as the plugin gives it (its label, icon, keys). */
  item: ToolbarItem;
  /** Whether it is what the selection is (the paragraph's style). */
  active: boolean;
  /** Whether it can't be done here (what is already active stays enabled, to read). */
  disabled: boolean;
  /** Runs it, the keys back in the document. */
  select(): void;
}

/** What {@link useToolbarItem} returns. @beta */
export interface ToolbarItemState {
  /** The item; `null` where no plugin has one of that key (render nothing). */
  readonly item: ToolbarItem | null;
  /** A toggle's state (`item.active`), `undefined` for an item without one. */
  readonly pressed: boolean | undefined;
  /** Whether it does nothing at the selection (text styling with a component selected whole). */
  readonly disabled: boolean;
  /** A picker's or prompt's value at the selection (the colour, the font, the link's address). */
  readonly value: string | null;
  /**
   * What the picker shows: its value, else for a font or size picker what the pages have at the
   * selection (the font Typst lays the text in where the source names none); `null` where that differs.
   */
  readonly shown: string | null;
  /** A menu's current entry's name (the paragraph's style), or its label. */
  readonly current: string | null;
  /** A menu's entries. */
  readonly entries: readonly ToolbarItemEntry[];
  /** Runs `command` (default the item's own), the keys back in the document. */
  run(command?: EditorCommand): void;
}

/**
 * A plugin's toolbar item (by its key, or the item) at the selection, for a button, menu or picker
 * of your own: rendering again only when what it shows changes. Inside `<EditorReady>`.
 * @beta
 */
export const useToolbarItem = (key: string | ToolbarItem): ToolbarItemState => {
  const view = useReadyView();
  const item = typeof key === "string" ? findToolbarItem(view, key) : key;
  useEditorSelector((v) => signature(v, item));
  const { state, schema } = view;
  const run = (command?: EditorCommand) => {
    const c = command ?? item?.run;
    if (!c) return;
    view.run(c);
    view.focus();
  };
  if (!item)
    return { item, pressed: undefined, disabled: true, value: null, shown: null, current: null, entries: [], run };
  const node = !!state.selection.node;
  const entries = (item.items ?? []).map((i) => {
    const active = !!i.active?.(state, schema);
    return { item: i, active, disabled: !active && !canRun(view, i), select: () => run(i.run) };
  });
  return {
    item,
    pressed: item.items || item.picker || item.prompt ? undefined : (item.active?.(state, schema) ?? undefined),
    disabled:
      item.picker || item.prompt ? node : item.items ? !item.items.some((i) => canRun(view, i)) : !canRun(view, item),
    value: item.picker?.value(state, schema) ?? item.prompt?.value(state, schema) ?? null,
    shown: shownOf(view, item),
    current: item.current?.(state, schema) ?? null,
    entries,
    run,
  };
};

/** What a button's hook returns: whether it is on, whether it can be pressed, and what a press does. @beta */
export interface ToolbarButtonState {
  /** Whether it shows pressed (`aria-pressed`); `undefined` for a plain button. */
  readonly pressed: boolean | undefined;
  /** Whether it does nothing at the selection (`disabled`). */
  readonly disabled: boolean;
  /** For its `onClick`: does it, the keys back in the document. */
  onClick(): void;
}

/**
 * A mark's toggle (`strong`, `emph`, `underline`, `strike`, `sub`, `super`, or a plugin's own
 * function): pressed where the selection has it, a press puts it on or takes it off.
 * @beta
 */
export const useMarkToolbarButton = (mark: string): ToolbarButtonState => {
  const view = useReadyView();
  const command = useMemo(() => toggleMark({ name: mark }), [mark]);
  const state = (v: EditorView) => ({
    pressed: isMarked(v.state, { name: mark }, v.state.from, v.state.to, v.schema),
    disabled: command(v.state, v.schema) === null,
  });
  const { pressed, disabled } = useEditorSelector(
    state,
    (a, b) => a.pressed === b.pressed && a.disabled === b.disabled,
  );
  return {
    pressed,
    disabled,
    onClick: () => {
      view.run(command);
      view.focus();
    },
  };
};

/**
 * A button for any command (an edit of yours: `insertBlock(…)`): disabled where it changes nothing,
 * pressed while `active` says so.
 * @beta
 */
export const useCommandButton = (
  command: EditorCommand,
  active?: (state: EditorState, view: EditorView) => boolean,
): ToolbarButtonState => {
  const view = useReadyView();
  const sig = useEditorSelector((v) => `${command(v.state, v.schema) === null}|${active ? active(v.state, v) : ""}`);
  const [disabled, pressed] = sig.split("|");
  return {
    pressed: active ? pressed === "true" : undefined,
    disabled: disabled === "true",
    onClick: () => {
      view.run(command);
      view.focus();
    },
  };
};

/** Undo's or Redo's button: disabled with nothing to undo or redo. @beta */
export const useHistoryButton = (which: "undo" | "redo"): ToolbarButtonState => {
  const view = useReadyView();
  const disabled = useEditorSelector((v) => (which === "undo" ? !v.history.canUndo : !v.history.canRedo));
  return { pressed: undefined, disabled, onClick: () => (which === "undo" ? view.undo() : view.redo()) };
};

/** What {@link useClipboardButton} does: Word's Cut, Copy, Paste, and Paste as text only. @beta */
export type ClipboardAction = "cut" | "copy" | "paste" | "paste-text";

/** What {@link useClipboardButton} returns. @beta */
export interface ClipboardButton extends ToolbarButtonState {
  /**
   * The browser didn't let the page read the clipboard (a Paste refused, or not allowed): the button
   * should say to press Ctrl+V. Until {@link ClipboardButton.dismiss} or the next press.
   */
  readonly refused: boolean;
  /** Forgets the refusal (its message closed). */
  dismiss(): void;
}

/**
 * Cut, Copy or Paste from a toolbar, as the keys do: Cut and Copy are disabled with nothing
 * selected; Paste reads the clipboard (the browser may ask first, or refuse: `refused`), and what was
 * copied here comes back with its formatting (`paste-text`: never).
 * @beta
 */
export const useClipboardButton = (action: ClipboardAction): ClipboardButton => {
  const view = useReadyView();
  const [refused, setRefused] = useState(false);
  const paste = action === "paste" || action === "paste-text";
  const disabled = useEditorSelector((v) => (paste ? false : v.state.empty));
  return {
    pressed: undefined,
    disabled,
    refused,
    dismiss: () => setRefused(false),
    onClick: () => {
      setRefused(false);
      if (!paste) {
        view.copy(action === "cut");
        view.focus();
        return;
      }
      const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
      if (!clipboard?.readText) return setRefused(true);
      clipboard.readText().then(
        (text) => {
          view.paste(text, action === "paste-text");
          view.focus();
        },
        () => setRefused(true),
      );
    },
  };
};

/**
 * Word's Grow Font and Shrink Font: the selection's size one point up (`1`) or down (`-1`) from what
 * the toolbar shows. Disabled where the editor has no size picker, or a component is selected whole.
 * @beta
 */
export const useFontStepButton = (by: 1 | -1): ToolbarButtonState => {
  const view = useReadyView();
  const disabled = useEditorSelector(
    (v) => !!v.state.selection.node || !v.plugins.some((p) => p.toolbar?.some((i) => i.picker?.kind === "size")),
  );
  return {
    pressed: undefined,
    disabled,
    onClick: () => {
      stepFontSize(view, by);
      view.focus();
    },
  };
};

const BUILT_IN = new Set(basicPlugins.map((p) => p.key));

/**
 * The toolbar (or floating) items of the editor's plugins other than its own (`basicPlugins`, whose
 * items a toolbar places itself), in their groups: a plugin's buttons, wherever you put them.
 * @beta
 */
export const usePluginToolbarItems = (where: "toolbar" | "floating" = "toolbar"): ToolbarItem[][] => {
  const view = useReadyView();
  return useMemo(
    () => groupItems(view.plugins.filter((p) => !BUILT_IN.has(p.key)).flatMap((p) => p[where] ?? [])),
    [view, where],
  );
};

// ---------------------------------------------------------------------------
// Groups and the ⋮ menu

/** Where a group is: the fixed toolbar's row, its ⋮ menu, or the floating toolbar. @beta */
export interface ToolbarScopeValue {
  /** Which toolbar the groups are in, and where in it. */
  readonly location: "row" | "overflow" | "floating";
  /** The groups in the ⋮ menu, by name. */
  readonly hidden: ReadonlySet<string>;
  /** The first group shown here (it has no separator before it). */
  readonly first: string | undefined;
  /** Where `<ToolbarEnd>`'s content goes: the fixed toolbar's end, past the row (`null` elsewhere). */
  readonly end: HTMLElement | null;
}

/** The toolbar a group is in: a provider from `useFixedToolbar`'s or `useFloatingToolbar`'s scopes. @beta */
export const ToolbarScope = createContext<ToolbarScopeValue | null>(null);

const NONE: ReadonlySet<string> = new Set();

/** What {@link useToolbarGroup} returns. @beta */
export interface ToolbarGroupState {
  /** Whether its buttons render here (in the row while they fit, in the ⋮ menu when they don't). */
  readonly show: boolean;
  /** Whether it is the first group shown here: no separator before it. */
  readonly first: boolean;
  /** For the group's element (in the row, also while hidden, so the toolbar knows the groups' order). */
  readonly props: {
    "data-toolbar-group": string;
    "data-toolbar-priority"?: number;
    hidden?: boolean;
  };
  /** Whether to render the group's element at all (not in the ⋮ menu while it is in the row). */
  readonly render: boolean;
}

/**
 * A group of a toolbar's buttons, by name: the ⋮ menu hides whole groups, the least used first (by
 * `priority`, higher staying longer; Google Docs' order for the editor's own names, and a name it
 * doesn't know goes first).
 * @beta
 */
export const useToolbarGroup = (name: string, priority?: number): ToolbarGroupState => {
  const scope = useContext(ToolbarScope);
  const location = scope?.location ?? "floating";
  const hidden = !!scope?.hidden.has(name);
  const show = location === "overflow" ? hidden : !hidden;
  return {
    show,
    first: scope?.first === name,
    render: location !== "overflow" || hidden,
    props: {
      "data-toolbar-group": name,
      ...(priority !== undefined ? { "data-toolbar-priority": priority } : {}),
      ...(location === "row" && hidden ? { hidden: true } : {}),
    },
  };
};

/**
 * Where `<ToolbarEnd>`'s content goes: the fixed toolbar's end, past the row of groups (it never goes
 * into the ⋮ menu); `null` outside the fixed toolbar's row (render nothing).
 * @beta
 */
export const useToolbarEnd = (): HTMLElement | null => {
  const scope = useContext(ToolbarScope);
  return scope?.location === "row" ? scope.end : null;
};

/** Room the ⋮ button takes, with its separator. */
const MORE_WIDTH = 44;

/**
 * Which groups go into the ⋮ menu first where the row has no room: the least used. Bold, italic
 * and underline, the insert menu, and undo stay longest. A group of another name goes before all of them.
 */
const HIDE_ORDER = [
  "editing",
  "sort",
  "case",
  "script",
  "clear",
  "indent",
  "list",
  "align",
  "paragraph",
  "insert",
  "zoom",
  "clipboard",
  "color",
  "size",
  "font",
  "styles",
  "tools",
  "history",
  "marks",
  "add",
];

/** A group's priority by name: Google Docs' order for the editor's own names, `-1` for another. */
const priorityOf = (name: string): number => HIDE_ORDER.indexOf(name);

/**
 * The groups to put in the ⋮ menu so the rest fit `room`, given each group's width by name, least
 * used first (`priority`, higher staying longer; default Google Docs' order).
 * @beta
 */
export const groupsToHide = (
  keys: readonly string[],
  widths: ReadonlyMap<string, number>,
  room: number,
  priority: (name: string) => number = priorityOf,
): string[] => {
  const width = (k: string) => widths.get(k) ?? 0;
  const total = keys.reduce((a, k) => a + width(k), 0);
  if (total <= room + 0.5) return [];
  const order = [...keys].sort((a, b) => priority(a) - priority(b) || keys.indexOf(b) - keys.indexOf(a));
  const hidden: string[] = [];
  let used = total + MORE_WIDTH;
  for (const k of order) {
    if (used <= room) break;
    hidden.push(k);
    used -= width(k);
  }
  // Room left by a wide group that went: the narrower ones after it in the order come back, most used first.
  for (const k of [...hidden].reverse()) {
    if (used + width(k) > room) continue;
    hidden.splice(hidden.indexOf(k), 1);
    used += width(k);
  }
  return hidden;
};

/** The names of the groups directly in `el`, in order. */
const groupsIn = (el: Element | null): HTMLElement[] =>
  [...(el?.children ?? [])].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.hasAttribute("data-toolbar-group"),
  );

/** The groups' names in a container, in order, kept as they come and go. */
const useGroupOrder = (ref: RefObject<HTMLElement | null>, active = true): readonly string[] => {
  const [order, setOrder] = useState<readonly string[]>([]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const read = () => {
      const next = groupsIn(el)
        .filter((g) => !g.hidden)
        .map((g) => g.dataset.toolbarGroup as string);
      setOrder((o) => (o.join("\n") === next.join("\n") ? o : next));
    };
    read();
    const changes = new MutationObserver(read);
    changes.observe(el, { childList: true, attributes: true, attributeFilter: ["hidden"], subtree: true });
    return () => changes.disconnect();
  }, [ref, active]);
  return order;
};

/**
 * Where the focus goes when a popup closes: back where it was when it opened (the document, after a
 * click on a button that leaves the focus there; the button, from the keyboard), so the selection is
 * as it was.
 */
const useReturnFocus = (button: RefObject<HTMLElement | null>) => {
  // One object for the component's life: effects that remember don't run again for it.
  const [focus] = useState(() => {
    let before: HTMLElement | null = null;
    return {
      remember: () => {
        const active = button.current?.ownerDocument.activeElement;
        before = active instanceof HTMLElement && active !== active.ownerDocument.body ? active : null;
      },
      restore: () => {
        const el = before?.isConnected ? before : button.current;
        before = null;
        el?.focus({ preventScroll: true });
      },
    };
  });
  return focus;
};

// ---------------------------------------------------------------------------
// Registries: what opens what, across a view's toolbars

/** A view's prompt buttons by their item's key, in the order they were mounted: what opens their fields. */
const prompts = new WeakMap<EditorView, { key: string; button: () => HTMLElement | null; open: () => void }[]>();

/** What opens and closes a view's ⋮ menu, while the fixed toolbar has one. */
const overflows = new WeakMap<EditorView, { show(): void; close(): void }>();

/** A prompt to open once its button is mounted (in the ⋮ menu, which was opened for it). */
const pending = new WeakMap<EditorView, string>();

/** What focuses a view's fixed toolbar (its Tab stop). */
const toolbars = new WeakMap<EditorView, () => boolean>();

/** What shows the fixed toolbar's other tabs, one after another, for a prompt whose button is on one of them. */
const revealers = new WeakMap<EditorView, (key: string) => boolean>();

/**
 * Opens a prompt item's field (the link's, on Ctrl+K) from the toolbar that shows it: the floating
 * one over a selection, else the fixed one (from its ⋮ menu, opened for it). `false` when no toolbar
 * has the item.
 * @beta
 */
export const openPrompt = (view: EditorView, key: string): boolean => {
  if (openShown(view, key)) return true;
  // On another of the fixed toolbar's tabs (Word's Insert has the link): each shown until it is there.
  if (revealers.get(view)?.(key)) return true;
  // In the fixed toolbar's ⋮ menu: opened, then the field once its button is there.
  const more = overflows.get(view);
  if (!more) return false;
  pending.set(view, key);
  more.show();
  return true;
};

/** Opens a prompt item's field from a toolbar where its button shows; `false` where none does. */
const openShown = (view: EditorView, key: string): boolean => {
  // Not the floating toolbar's at a caret: it is going (it shows over a selection only), and its field with it,
  // though it may still be there for the frame it takes to follow the view.
  const { selection } = view.state;
  const floats = selection.anchor !== selection.head && !selection.node;
  const shown = (prompts.get(view) ?? []).filter((p) => {
    const b = p.button();
    if (!b || p.key !== key || getComputedStyle(b).visibility === "hidden") return false;
    return floats || !b.closest(SEL.floating);
  });
  const one = shown.find((p) => p.button()?.closest(SEL.floating)) ?? shown[0];
  if (!one) return false;
  // In a narrow editor the fixed toolbar's button may be scrolled out of its row.
  one.button()?.scrollIntoView({ block: "nearest", inline: "nearest" });
  one.open();
  return true;
};

/** Focuses the view's fixed toolbar, at its Tab stop (Alt+F10); `false` without one. @beta */
export const focusToolbar = (view: EditorView): boolean => toolbars.get(view)?.() ?? false;

// ---------------------------------------------------------------------------
// The fixed toolbar

/** The fixed toolbar's controls the arrows move between: its buttons and fields, not a hidden file input. */
const CONTROL = 'button, input:not([type="file"]):not([type="hidden"])';

/**
 * Whether a key moves the caret in a field (the font size's) rather than to the next control: Left and
 * Home inside its text, Right and End before its end. At an edge, the arrows go on to the next control.
 */
const movesInField = (e: ReactKeyboardEvent): boolean => {
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || field.selectionStart === null) return false;
  const { selectionStart: start, selectionEnd: end, value } = field;
  if (start !== end) return e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End";
  if (e.key === "ArrowLeft" || e.key === "Home") return start > 0;
  if (e.key === "ArrowRight" || e.key === "End") return (end ?? 0) < value.length;
  return false;
};

/** Options of {@link useFixedToolbar}. @beta */
export interface FixedToolbarOptions {
  /** Its accessible name (default `Formatting`). */
  label?: string;
  /** The room a group's separator takes (px, margins included): the first group shown has none. Default 9. */
  separatorWidth?: number;
}

/** What {@link useFixedToolbar} returns. @beta */
export interface FixedToolbar {
  /** For the toolbar's element: a WAI-ARIA toolbar, one Tab stop, the arrows, Escape back to the document. */
  readonly toolbarProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    "aria-orientation": "horizontal";
    "data-typst-editor-toolbar": "";
    onFocus(event: ReactFocusEvent): void;
    onKeyDown(event: ReactKeyboardEvent): void;
  };
  /** For the row the groups are in (one line, overflow hidden): measured to know how many fit. */
  readonly rowRef: RefObject<HTMLDivElement | null>;
  /** For the element at the toolbar's end, past the row, where `<ToolbarEnd>`'s content goes. */
  endRef(el: HTMLElement | null): void;
  /** The groups in the ⋮ menu, by name, in order (none: no ⋮ button). */
  readonly overflow: readonly string[];
  /** For a {@link ToolbarScope} provider around the groups in the row. */
  readonly rowScope: ToolbarScopeValue;
  /** For a {@link ToolbarScope} provider around the same groups in the ⋮ menu. */
  readonly overflowScope: ToolbarScopeValue;
}

/**
 * The toolbar above the pages, in one row whatever its width: the groups inside it
 * (`useToolbarGroup`, in the row's `ToolbarScope`) that don't fit go into a ⋮ menu (render the same
 * groups again in the menu's `ToolbarScope`), so its height, and the pages under it, never move.
 * Its controls are its buttons and fields: one is its Tab stop, the arrows, Home and End move between
 * them, Escape goes back to the document; Alt+F10 in the document comes to it.
 * @beta
 */
export const useFixedToolbar = (options: FixedToolbarOptions = {}): FixedToolbar => {
  const view = useReadyView();
  const separator = options.separatorWidth ?? 9;
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  /** The groups in the ⋮ menu, by name. */
  const [hidden, setHidden] = useState<readonly string[]>([]);
  /** The groups' order in the row and the first shown. */
  const [layout, setLayout] = useState<{ order: readonly string[]; first: string | undefined }>({
    order: [],
    first: undefined,
  });
  /** Each group's width by name, as last measured in the row (a hidden one keeps its last). */
  const widths = useRef(new Map<string, number>());
  /** The control that is the toolbar's Tab stop: the one last focused. */
  const stop = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  // The toolbar's own controls: not those of a popup opened from it (another layer).
  const controls = useCallback(
    () =>
      [...(bar.current?.querySelectorAll<HTMLButtonElement | HTMLInputElement>(CONTROL) ?? [])].filter(
        (c) => c.closest(SEL.toolbar) === bar.current && !c.closest("[hidden]"),
      ),
    [],
  );
  const rove = useCallback(
    (to?: HTMLButtonElement | HTMLInputElement) => {
      const all = controls();
      const enabled = all.filter((b) => !b.disabled);
      const next = to ?? (stop.current && enabled.includes(stop.current) ? stop.current : (enabled[0] ?? null));
      stop.current = next;
      for (const b of all) {
        const index = b === next ? 0 : -1;
        if (b.tabIndex !== index) b.tabIndex = index;
      }
      // A control disabled under the focus (Undo, with nothing left to undo) would keep it, and take no keys.
      const active = bar.current?.ownerDocument.activeElement as HTMLButtonElement | HTMLInputElement | null;
      if (active?.disabled && all.includes(active)) next?.focus();
    },
    [controls],
  );
  /** How many groups fit: their widths (each shown one's now, a hidden one's last) against the row's. */
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const groups = groupsIn(el);
    const shown = groups.filter((g) => !g.hidden);
    // Without its separator: the first shown has none, wherever it was. Groups of one name (a plugin's
    // items in a group the layout has too) show and hide together: their widths add up.
    const measured = new Map<string, number>();
    for (const [i, g] of shown.entries()) {
      const name = g.dataset.toolbarGroup as string;
      measured.set(name, (measured.get(name) ?? 0) + g.getBoundingClientRect().width + (i === 0 ? separator : 0));
    }
    for (const [name, width] of measured) widths.current.set(name, width);
    const order = [...new Set(groups.map((g) => g.dataset.toolbarGroup as string))];
    const priorities = new Map(
      groups.flatMap((g) =>
        g.dataset.toolbarPriority === undefined
          ? []
          : [[g.dataset.toolbarGroup as string, Number(g.dataset.toolbarPriority)]],
      ),
    );
    const next = groupsToHide(order, widths.current, el.clientWidth, (n) => priorities.get(n) ?? priorityOf(n));
    setHidden((h) => (h.join("\n") === next.join("\n") ? h : next));
    const first = order.find((n) => !next.includes(n));
    setLayout((l) => (l.order.join("\n") === order.join("\n") && l.first === first ? l : { order, first }));
  }, [separator]);
  // Measured when the row's width changes, a group's does (what it shows), or groups come and go; and
  // the Tab stop kept on a control that can take it.
  useLayoutEffect(() => {
    const el = row.current;
    const root = bar.current;
    if (!el || !root) return;
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(el);
      for (const g of groupsIn(el)) sizes.observe(g);
    };
    watch();
    measure();
    rove();
    const groups = new MutationObserver(() => {
      watch();
      measure();
    });
    groups.observe(el, { childList: true, attributes: true, attributeFilter: ["hidden"] });
    const states = new MutationObserver(() => rove());
    states.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => {
      sizes.disconnect();
      groups.disconnect();
      states.disconnect();
    };
  }, [measure, rove]);
  // Alt+F10 in the document: to the toolbar's Tab stop.
  useEffect(() => {
    const focus = () => {
      const first =
        stop.current?.isConnected && !stop.current.disabled ? stop.current : controls().find((c) => !c.disabled);
      first?.focus();
      return !!first;
    };
    toolbars.set(view, focus);
    return () => {
      if (toolbars.get(view) === focus) toolbars.delete(view);
    };
  }, [view, controls]);
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const rowScope = useMemo<ToolbarScopeValue>(
    () => ({ location: "row", hidden: hiddenSet, first: layout.first, end }),
    [hiddenSet, layout.first, end],
  );
  const overflowScope = useMemo<ToolbarScopeValue>(
    () => ({ location: "overflow", hidden: hiddenSet, first: layout.order.find((n) => hiddenSet.has(n)), end: null }),
    [hiddenSet, layout.order],
  );
  // A popover's keys and focus come here too, through React's tree: only the toolbar's own controls count.
  const own = (target: EventTarget) => controls().includes(target as HTMLButtonElement);
  return {
    toolbarProps: {
      ref: bar,
      role: "toolbar",
      "aria-label": options.label ?? "Formatting",
      "aria-orientation": "horizontal",
      "data-typst-editor-toolbar": "",
      onFocus: (e) => {
        if (own(e.target)) rove(e.target as HTMLButtonElement);
      },
      onKeyDown: (e) => {
        if (!own(e.target) || e.ctrlKey || e.metaKey || e.altKey || movesInField(e)) return;
        const enabled = controls().filter((b) => !b.disabled);
        const at = enabled.indexOf(e.target as HTMLButtonElement);
        const n = enabled.length;
        if (e.key === "ArrowRight") enabled[(at + 1) % n]?.focus();
        else if (e.key === "ArrowLeft") enabled[(at + n - 1) % n]?.focus();
        else if (e.key === "Home") enabled[0]?.focus();
        else if (e.key === "End") enabled[n - 1]?.focus();
        else if (e.key === "Escape") view.focus();
        else return;
        e.preventDefault();
      },
    },
    rowRef: row,
    endRef: setEnd,
    overflow: layout.order.filter((n) => hiddenSet.has(n)),
    rowScope,
    overflowScope,
  };
};

// ---------------------------------------------------------------------------
// Tabs

/** What {@link useToolbarTabs} returns. @beta */
export interface ToolbarTabs {
  /** The tabs' names, in the order they were registered (the order they are in). */
  readonly names: readonly string[];
  /** The tab shown: the one chosen, else the first; `null` without tabs. */
  readonly active: string | null;
  /** Shows a tab. */
  select(name: string): void;
  /** Lists a tab (when it mounts); returns what takes it off the list. */
  register(name: string): () => void;
}

/** Calls `then` once `done`, checked a frame at a time, or after `frames` frames without it. */
const within = (frames: number, done: () => boolean, then: () => void): void => {
  requestAnimationFrame(() => (done() || frames <= 1 ? then() : within(frames - 1, done, then)));
};

/**
 * The fixed toolbar's tabs, as Word's ribbon has them (Home, Insert, View): which one shows its groups.
 * A prompt's shortcut (Ctrl+K) whose button is on another tab shows the others in turn until its field
 * opens, in their rows, then in each tab's ⋮ menu, the one it started from first; and the tab it started
 * from again if none has it.
 * @beta
 */
export const useToolbarTabs = (): ToolbarTabs => {
  const view = useReadyView();
  const [names, setNames] = useState<readonly string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const register = useCallback((name: string) => {
    setNames((n) => (n.includes(name) ? n : [...n, name]));
    return () => setNames((n) => n.filter((x) => x !== name));
  }, []);
  const active = chosen !== null && names.includes(chosen) ? chosen : (names[0] ?? null);
  const latest = useRef({ names, active });
  latest.current = { names, active };
  /**
   * A prompt being looked for: the places left to look in, in turn (a tab's row, or its ⋮ menu: `true`),
   * whether the tab shown is shown for its ⋮ menu, and the tab it started from.
   */
  const search = useRef<{ key: string; places: [string, boolean][]; more?: boolean; from: string } | null>(null);
  /** On to the next place, or back to the tab it started from. */
  const step = () => {
    const s = search.current;
    if (!s) return;
    const place = s.places.shift();
    if (!place) {
      search.current = null;
      setChosen(s.from);
      return;
    }
    s.more = place[1];
    if (place[0] === latest.current.active) look();
    else setChosen(place[0]);
  };
  /**
   * Looks in the tab shown once it is measured (a button mounted as it shows may go into its ⋮ menu a
   * frame or two after): in its row, or in its ⋮ menu, opened (its button there takes the prompt as it
   * mounts) and closed again without it.
   */
  const look = () => {
    const s = search.current;
    const gone = () => search.current !== s;
    within(3, gone, () => {
      const more = overflows.get(view);
      if (!s || gone()) return;
      if (openShown(view, s.key)) search.current = null;
      else if (!s.more || !more) step();
      else {
        pending.set(view, s.key);
        more.show();
        const taken = () => pending.get(view) !== s.key;
        within(
          12,
          () => gone() || taken(),
          () => {
            if (gone()) return;
            if (taken()) search.current = null;
            else {
              pending.delete(view);
              more.close();
              step();
            }
          },
        );
      }
    });
  };
  /** This render's: what the effects call. */
  const steps = useRef({ step, look });
  steps.current = { step, look };
  useEffect(() => {
    const reveal = (key: string) => {
      const { names, active } = latest.current;
      if (active === null) return false;
      // Every other tab's row, then each tab's ⋮ menu, the one it started from first.
      const others = names.filter((n) => n !== active);
      search.current = {
        key,
        places: [
          ...others.map((n) => [n, false] as [string, boolean]),
          ...[active, ...others].map((n) => [n, true] as [string, boolean]),
        ],
        from: active,
      };
      steps.current.step();
      return true;
    };
    revealers.set(view, reveal);
    return () => {
      search.current = null;
      if (revealers.get(view) === reveal) revealers.delete(view);
    };
  }, [view]);
  // A tab shown for a search: looked in.
  useEffect(() => {
    if (search.current && active !== null) steps.current.look();
  }, [active]);
  return useMemo(() => ({ names, active, select: setChosen, register }), [names, active, register]);
};

// ---------------------------------------------------------------------------
// The ⋮ menu

/** What {@link useOverflowMenu} returns. @beta */
export interface OverflowMenu {
  /** Whether the ⋮ menu is open. */
  readonly open: boolean;
  /**
   * Closes it, the focus back where it was when it opened; `restoreFocus` false leaves the focus where
   * it went (a press outside it, on another of the toolbar's controls, the size field).
   */
  close(restoreFocus?: boolean): void;
  /** For the ⋮ button's `onClick`: opened from the keys (the button had the focus), the focus goes into its row. */
  toggle(): void;
  /** For the ⋮ button: what the focus goes back to from the keys. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  /** For the row of what didn't fit: a toolbar of its own, the arrows between its controls, Tab out. */
  readonly rowProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    onKeyDown(event: ReactKeyboardEvent): void;
  };
}

/**
 * The ⋮ button's menu: the row of what didn't fit, as Google Docs opens it under the toolbar. A
 * prompt's shortcut (Ctrl+K) opens it when its item is in there.
 * @beta
 */
export const useOverflowMenu = (): OverflowMenu => {
  const view = useReadyView();
  const [open, setOpen] = useState(false);
  const latest = useRef(open);
  latest.current = open;
  const button = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus(button);
  const row = useRef<HTMLDivElement>(null);
  /** Opened from the keys (the button had the focus): the focus goes into its row. */
  const fromKeys = useRef(false);
  /** The row's controls, not those of the popups opened from it (another layer). */
  const controls = () =>
    [...(row.current?.querySelectorAll<HTMLElement>(`button:not(:disabled), ${CONTROL}`) ?? [])].filter(
      (c) => !(c as HTMLButtonElement).disabled,
    );
  useEffect(() => {
    if (!open || !fromKeys.current) return;
    fromKeys.current = false;
    const frame = requestAnimationFrame(() => controls()[0]?.focus());
    return () => cancelAnimationFrame(frame);
  });
  useEffect(() => {
    const menu = {
      show: () => {
        if (latest.current) return;
        focus.remember();
        setOpen(true);
      },
      close: () => {
        if (!latest.current) return;
        focus.restore();
        setOpen(false);
      },
    };
    overflows.set(view, menu);
    return () => {
      if (overflows.get(view) === menu) overflows.delete(view);
    };
  }, [view, focus]);
  const close = (restoreFocus = true) => {
    if (restoreFocus) focus.restore();
    setOpen(false);
  };
  return {
    open,
    close,
    toggle: () => {
      if (open) return close();
      fromKeys.current = button.current?.ownerDocument.activeElement === button.current;
      focus.remember();
      setOpen(true);
    },
    buttonRef: button,
    rowProps: {
      ref: row,
      role: "toolbar",
      "aria-label": "More formatting",
      onKeyDown: (e) => {
        const all = controls();
        const at = all.indexOf(e.target as HTMLElement);
        if (at < 0 || e.ctrlKey || e.metaKey || e.altKey || movesInField(e)) return;
        const n = all.length;
        if (e.key === "ArrowRight") all[(at + 1) % n]?.focus();
        else if (e.key === "ArrowLeft") all[(at + n - 1) % n]?.focus();
        else if (e.key === "Home") all[0]?.focus();
        else if (e.key === "End") all[n - 1]?.focus();
        else if (e.key === "Tab") return close();
        else return;
        e.preventDefault();
      },
    },
  };
};

// ---------------------------------------------------------------------------
// A prompt's field (a link's URL)

/** What {@link usePromptField} returns. @beta */
export interface PromptField {
  /** Whether the field is open. */
  readonly open: boolean;
  /** Opens the field with what the item has at the selection (the link's URL), or closes it. */
  toggle(): void;
  /** Closes the field, the focus back where it was when it opened. */
  close(): void;
  /** The item's value at the selection (the link's URL), `null` where it has none: its button shows pressed. */
  readonly current: string | null;
  /** What the field holds. */
  readonly draft: string;
  /** For the field's `onChange` (a refusal is forgotten). */
  setDraft(text: string): void;
  /** What was typed isn't something the item takes (a link that would run code): the field says so. */
  readonly refused: boolean;
  /** Applies what was typed (Enter); refused, the field stays open. */
  submit(): void;
  /** Takes the item off (the link). */
  remove(): void;
  /** For the button: a prompt's shortcut (Ctrl+K) opens the field of the toolbar it is shown in. */
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
}

/**
 * A prompt item's field (`ToolbarItem.prompt`: a link's URL): opened from its button, or by its
 * shortcut (Ctrl+K) from the toolbar that shows it; Enter applies it, Remove takes it off.
 * @beta
 */
export const usePromptField = (item: ToolbarItem): PromptField => {
  const view = useReadyView();
  const prompt = item.prompt as NonNullable<ToolbarItem["prompt"]>;
  const [open, setOpen] = useState(false);
  const [draft, setDraftState] = useState("");
  const [refused, setRefused] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus(button);
  useHoldFloating(open);
  const current = prompt.value(view.state, view.schema);
  const close = () => {
    focus.restore();
    setOpen(false);
  };
  const show = () => {
    if (open) return close();
    // Read now, not at the last render: the toolbars follow the view a frame late, and Ctrl+K may come sooner.
    setDraftState(prompt.value(view.state, view.schema) ?? "");
    setRefused(false);
    focus.remember();
    setOpen(true);
  };
  const apply = (value: string | null) => {
    const command = prompt.apply(value);
    // Refused: the field stays open and says so, rather than closing as if it had worked.
    if (value?.trim() && command(view.state, view.schema) === null) return setRefused(true);
    close();
    view.run(command);
    view.focus();
  };
  const latest = useRef({ open, show });
  latest.current = { open, show };
  useEffect(() => {
    const entry = {
      key: item.key,
      button: () => button.current,
      open: () => {
        if (!latest.current.open) latest.current.show();
      },
    };
    const list = prompts.get(view) ?? [];
    prompts.set(view, list);
    list.push(entry);
    if (pending.get(view) === item.key) {
      pending.delete(view);
      entry.open();
    }
    return () => {
      list.splice(list.indexOf(entry), 1);
    };
  }, [view, item.key]);
  return {
    open,
    toggle: show,
    close,
    current,
    draft,
    setDraft: (text) => {
      setDraftState(text);
      setRefused(false);
    },
    refused,
    submit: () => apply(draft),
    remove: () => apply(null),
    buttonRef: button,
  };
};

// ---------------------------------------------------------------------------
// The floating toolbar

/**
 * Says a popover is open on the floating toolbar around it, until what it returns is called: the
 * floating toolbar stays while its link field has the focus the document had. Provided by the
 * floating toolbar (`useFloatingToolbar`'s `hold`).
 * @beta
 */
export const FloatingHold = createContext<(() => () => void) | null>(null);

/** Keeps the floating toolbar around this popover while `open` (see {@link FloatingHold}). @beta */
export const useHoldFloating = (open: boolean): void => {
  const hold = useContext(FloatingHold);
  useLayoutEffect(() => (open ? hold?.() : undefined), [hold, open]);
};

/** Between the floating toolbar and the selection's line. */
const GAP = 10;

/** What {@link useFloatingToolbar} returns. @beta */
export interface FloatingToolbar {
  /** Whether it shows: a text selection, the editor focused (or a popover of its own open), the pointer released. */
  readonly show: boolean;
  /** For a {@link ToolbarScope} provider around its groups (`useToolbarGroup`). */
  readonly scope: ToolbarScopeValue;
  /** For the toolbar's element (fixed): measured and placed. */
  readonly toolbarProps: {
    ref: RefObject<HTMLDivElement | null>;
    role: "toolbar";
    "aria-label": string;
    "data-typst-editor-floating": "";
    style: CSSProperties;
  };
  /** For {@link FloatingHold}'s provider around its controls. */
  hold(): () => void;
}

/**
 * The toolbar over a text selection (Plate's floating toolbar), while the editor has focus: above
 * its first line and clear of it, centred on it; below its last line where there is no room above,
 * under the fixed toolbar; never over the bar of the component the selection is in. It comes once
 * the pointer is released (not under a drag going up), is hidden while the selection is scrolled
 * out of view, and stays inside the editor's box.
 * @beta
 */
export const useFloatingToolbar = (): FloatingToolbar => {
  const view = useReadyView();
  useEditorFrame(view);
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties | null>(null);
  // A popover of its own open (the link's field has the focus the document had).
  const [held, setHeld] = useState(0);
  const hold = useCallback(() => {
    setHeld((n) => n + 1);
    return () => setHeld((n) => n - 1);
  }, []);
  // The pointer down in the document: a selection being dragged out.
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (e.button === 0) setPressed(true);
    };
    const up = () => setPressed(false);
    view.element.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      view.element.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [view]);
  const { selection } = view.state;
  const show = (view.focused || held > 0) && !pressed && selection.anchor !== selection.head && !selection.node;
  // Placed again when the selection or the layout under it changes.
  useLayoutEffect(() => {
    if (!show) {
      setStyle(null);
      return;
    }
    const place = () => {
      const rects = view.selectionRects();
      const first = rects[0];
      const last = rects[rects.length - 1];
      const el = ref.current;
      if (!first || !last || !el) return setStyle(null);
      const pane = paneOf(view);
      // Measured at the width it may take: it wraps in an editor narrower than its row.
      const maxWidth = Math.max(pane.right - pane.left, 0);
      el.style.maxWidth = `${maxWidth}px`;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.filter((r) => Math.abs(r.top - first.top) < 2).map((r) => r.right));
      const x = Math.max(pane.left, Math.min((left + right) / 2 - width / 2, pane.right - width));
      const at = (top: number): Box => ({ left: x, right: x + width, top, bottom: top + height });
      // The bar of the component the selection is in has its place by the component: not over it.
      const bar = componentBarBox(view);
      const fits = (top: number) =>
        top >= pane.top + 4 && top + height <= pane.bottom - 4 && !(bar && overlaps(at(top), bar));
      // Above the selection; below it; then clear of the bar, above or below that.
      const y =
        [
          first.top - height - GAP,
          last.bottom + GAP,
          ...(bar ? [bar.top - height - GAP, bar.bottom + GAP] : []),
          // A selection taller than what shows: at the top of it, over the selection.
        ].find(fits) ?? pane.top + 4;
      // The selection scrolled out of view: not over the fixed toolbar, nor over what is around the pages.
      const out = last.bottom <= pane.top || first.top >= pane.bottom;
      setStyle({ position: "fixed", left: x, top: y, maxWidth, ...(out ? { visibility: "hidden" } : {}) });
    };
    place();
    // Again when the component's bar it keeps clear of moves: it may be placed after this (it renders
    // after the floating toolbar in an app's layout).
    const off = onBarMoved(view, place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      off();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [show, view, view.state, view.layout]);
  const order = useGroupOrder(ref, show);
  const scope = useMemo<ToolbarScopeValue>(
    () => ({ location: "floating", first: order[0], hidden: NONE, end: null }),
    [order],
  );
  return {
    show,
    scope,
    toolbarProps: {
      ref,
      role: "toolbar",
      "aria-label": "Selection",
      "data-typst-editor-floating": "",
      style: style ?? { position: "fixed", visibility: "hidden", left: 0, top: 0 },
    },
    hold,
  };
};
