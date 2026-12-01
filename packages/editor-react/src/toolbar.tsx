// The fixed toolbar above the pages and the floating one over a text selection, from the plugins'
// items. The fixed one is laid out as Google Docs' is: search, undo, redo, print and paint format,
// zoom, the text style, the font and its size, bold, italic, underline and the colours, link,
// image and the insert menu, alignment, lists, indentation and clear formatting; what doesn't fit
// goes, from the right, into a ⋮ menu. Toggles show whether a mark is on at the selection, menus
// what the block is, the font and size fields what the pages show there.

import type { EditorState, EditorView, ToolbarItem } from "@typstream/editor-core";
import {
  type CSSProperties,
  Fragment,
  memo,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FontMenu } from "./fonts";
import { useViewFrame } from "./hooks";
import { InsertMenu } from "./insert";
import { type Box, componentBarBox, overlaps, paneOf } from "./place";
import { FontSize, ImageMenu, laidOutText, PaintButton, type ToolbarActions, ZoomMenu } from "./tools";
import { Button, ColorMenu, Held, Layer, Menu, Popover, REPLACE_KEY, Separator, usePopup } from "./ui";

/** A view's prompt buttons by their item's key, in the order they were mounted: what opens their fields. */
const prompts = new WeakMap<EditorView, { key: string; button: () => HTMLElement | null; open: () => void }[]>();

/** What opens a view's ⋮ menu, while the fixed toolbar has one. */
const overflows = new WeakMap<EditorView, () => void>();

/** A prompt to open once its button is mounted (in the ⋮ menu, which was opened for it). */
const pending = new WeakMap<EditorView, string>();

/**
 * Opens a prompt item's field (the link's, on Ctrl+K) from the toolbar that shows it: the floating
 * one over a selection, else the fixed one. `false` when no toolbar has the item.
 */
export const openPrompt = (view: EditorView, key: string): boolean => {
  // Not the floating toolbar's at a caret: it is going (it shows over a selection only), and its field with it,
  // though it may still be there for the frame it takes to follow the view.
  const { selection } = view.state;
  const floats = selection.anchor !== selection.head && !selection.node;
  const shown = (prompts.get(view) ?? []).filter((p) => {
    const b = p.button();
    if (!b || p.key !== key || getComputedStyle(b).visibility === "hidden") return false;
    return floats || !b.closest(".tse-floating");
  });
  const one = shown.find((p) => p.button()?.closest(".tse-floating")) ?? shown[0];
  if (!one) {
    // In the fixed toolbar's ⋮ menu: opened, then the field once its button is there.
    const more = overflows.get(view);
    if (!more) return false;
    pending.set(view, key);
    more();
    return true;
  }
  // In a narrow editor the fixed toolbar's button may be scrolled out of its row.
  one.button()?.scrollIntoView({ block: "nearest", inline: "nearest" });
  one.open();
  return true;
};

/** A button opening a text field (a link's URL); Enter applies it, Remove takes it off. */
const PromptButton = ({
  item,
  view,
}: {
  item: ToolbarItem & { prompt: NonNullable<ToolbarItem["prompt"]> };
  view: EditorView;
}) => {
  const { open, button, close, toggle, anchor } = usePopup();
  const [draft, setDraft] = useState("");
  /** What was typed isn't something the item takes (a link that would run code). */
  const [refused, setRefused] = useState(false);
  const current = item.prompt.value(view.state, view.schema);
  const apply = (value: string | null) => {
    const command = item.prompt.apply(value);
    // Refused: the field stays open and says so, rather than closing as if it had worked.
    if (value?.trim() && command(view.state, view.schema) === null) return setRefused(true);
    close();
    view.run(command);
    view.focus();
  };
  const show = () => {
    // Read now, not at the last render: the toolbars follow the view a frame late, and Ctrl+K may come sooner.
    setDraft(item.prompt.value(view.state, view.schema) ?? "");
    setRefused(false);
    toggle();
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
  }, [view, item.key, button]);
  return (
    <>
      <Button
        label={item.label}
        icon={item.icon}
        shortcut={item.shortcut}
        buttonRef={button}
        expanded={open}
        popup="dialog"
        active={current !== null}
        // A component selected whole: a link would only take part of its text.
        disabled={!!view.state.selection.node}
        onClick={show}
      />
      {open && (
        <Popover anchor={anchor} onClose={close} ignore={button} label={item.label}>
          <form
            className="tse-field"
            style={{ padding: 4, minWidth: 260 }}
            onSubmit={(e) => {
              e.preventDefault();
              apply(draft);
            }}
          >
            <label htmlFor={`tse-prompt-${item.key}`}>{item.prompt.label}</label>
            <input
              id={`tse-prompt-${item.key}`}
              type="text"
              value={draft}
              placeholder={item.prompt.placeholder}
              // biome-ignore lint/a11y/noAutofocus: the popover opened to type into it
              autoFocus
              aria-invalid={refused || undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                setRefused(false);
              }}
            />
            {refused && (
              <small className="tse-invalid" role="alert">
                This address can't be used. Try one that starts with https://
              </small>
            )}
            <span className="tse-actions">
              <button type="submit" className="tse-button" data-variant="primary">
                Apply
              </button>
              {current !== null && (
                <button type="button" className="tse-button" data-variant="destructive" onClick={() => apply(null)}>
                  Remove
                </button>
              )}
            </span>
          </form>
        </Popover>
      )}
    </>
  );
};

const runnable = new WeakMap<EditorState, Map<ToolbarItem, boolean>>();

/**
 * Whether an item does anything at the view's state: what its `enabled` says, else whether its
 * command applies (Align in a list item doesn't). Worked out once per state.
 */
const canRun = (view: EditorView, item: ToolbarItem): boolean => {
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

/** One toolbar item at the view's state. */
export const Item = ({ item, view }: { item: ToolbarItem; view: EditorView }) => {
  const { state, schema } = view;
  const run = (command: NonNullable<ToolbarItem["run"]>) => {
    view.run(command);
    view.focus();
  };
  if (item.prompt)
    return <PromptButton item={item as ToolbarItem & { prompt: NonNullable<ToolbarItem["prompt"]> }} view={view} />;
  if (item.picker) {
    const value = item.picker.value(state, schema);
    const apply = item.picker.apply;
    // Text styling has nothing to style in a component selected whole (its marks are its own).
    const off = !!state.selection.node;
    if (item.picker.kind === "color")
      return (
        <ColorMenu
          label={item.label}
          icon={item.icon}
          value={value}
          options={item.picker.options}
          onSelect={(v) => run(apply(v))}
          disabled={off}
        />
      );
    if (item.picker.kind === "font")
      return (
        <FontMenu
          view={view}
          label={item.label}
          value={value}
          shown={value ?? laidOutText(view)?.font ?? null}
          options={item.picker.options}
          onSelect={(v) => run(apply(v))}
          disabled={off}
        />
      );
    if (item.picker.kind === "size")
      return (
        <FontSize
          item={item as ToolbarItem & { picker: NonNullable<ToolbarItem["picker"]> }}
          view={view}
          disabled={off}
        />
      );
    const current = item.picker.options.find((o) => o.value === value)?.label ?? "Default";
    return (
      <Menu
        label={item.label}
        className="tse-dropdown"
        disabled={off}
        text={current}
        entries={item.picker.options.map((o) => ({
          key: o.label,
          label: o.label,
          active: o.value === value,
          onSelect: () => run(apply(o.value)),
        }))}
      />
    );
  }
  if (item.items) {
    const current = item.current?.(state, schema) ?? null;
    const shown = item.items.find((i) => i.active?.(state, schema));
    const icon = item.icon && shown?.icon ? shown.icon : item.icon;
    return (
      <Menu
        label={item.label}
        icon={icon}
        // A word processor's box with the value in it (the text style), where it has no icon.
        className={item.icon ? undefined : `tse-dropdown tse-dropdown-${item.key}`}
        // An icon alone says little: its tooltip has the keys of what it opens.
        shortcut={item.shortcut ?? (item.icon ? item.items.flatMap((i) => i.shortcut ?? []) : undefined)}
        text={item.icon ? undefined : (current ?? item.label)}
        entries={item.items.map((i) => ({
          key: i.key,
          label: i.label,
          icon: i.icon,
          labelStyle: i.labelStyle,
          shortcut: i.shortcut,
          active: i.active?.(state, schema),
          // What the block already is stays readable; what can't be done here is greyed.
          disabled: !i.active?.(state, schema) && !canRun(view, i),
          onSelect: () => i.run && run(i.run),
        }))}
        disabled={!item.items.some((i) => canRun(view, i))}
      />
    );
  }
  const enabled = canRun(view, item);
  return (
    <Button
      label={item.label}
      icon={item.icon}
      shortcut={item.shortcut}
      active={item.active?.(state, schema) ?? undefined}
      disabled={!enabled}
      onClick={() => item.run && run(item.run)}
    />
  );
};

/** Items in groups, with separators between them; `order` sorts the groups. */
const grouped = (items: ToolbarItem[], order: readonly string[]): ToolbarItem[][] => {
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

/** Groups in the order Google Docs' toolbar has them; a plugin's own come after. */
const FIXED_ORDER = [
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
  "script",
];

/**
 * What a toolbar shows at the view's state, as a string: it renders again only when this changes,
 * not on every key.
 */
const stampOf = (view: EditorView, items: readonly ToolbarItem[]): string => {
  const { state, schema } = view;
  const shown = laidOutText(view);
  const parts: unknown[] = [
    view.history.canUndo,
    view.history.canRedo,
    shown?.size,
    shown?.font,
    !!state.selection.node,
  ];
  const visit = (item: ToolbarItem) => {
    if (item.prompt) parts.push(item.prompt.value(state, schema));
    else if (item.picker) parts.push(item.picker.value(state, schema));
    else if (item.items) {
      parts.push(item.current?.(state, schema) ?? null);
      for (const i of item.items) parts.push(i.active?.(state, schema) ?? null, canRun(view, i));
    } else parts.push(item.active?.(state, schema) ?? null, canRun(view, item));
  };
  for (const item of items) visit(item);
  return JSON.stringify(parts);
};

/**
 * The fixed toolbar's controls: its own row's (the ⋮ button and the font size's field included), then
 * the app's at its end.
 */
const CONTROLS =
  ":scope > .tse-fixed-items button, :scope > .tse-fixed-items input.tse-size-field, :scope > .tse-fixed-end button";

/** Room the ⋮ button takes, with its separator. */
const MORE_WIDTH = 44;

/**
 * Which groups go into the ⋮ menu first where the row has no room: the least used. Bold, italic
 * and underline, the insert menu, and undo stay longest. A plugin's own groups go before all of them.
 */
const HIDE_ORDER = [
  "script",
  "clear",
  "indent",
  "list",
  "align",
  "insert",
  "zoom",
  "color",
  "size",
  "font",
  "styles",
  "tools",
  "marks",
  "add",
];

/** The groups to put in the ⋮ menu so the rest fit `room`, given each group's width by key. */
export const groupsToHide = (keys: readonly string[], widths: ReadonlyMap<string, number>, room: number): string[] => {
  const width = (k: string) => widths.get(k) ?? 0;
  const total = keys.reduce((a, k) => a + width(k), 0);
  if (total <= room + 0.5) return [];
  const rank = (k: string) => {
    // A group an app's layout made again (`marks+3`) goes when the one it is part of would.
    const i = HIDE_ORDER.indexOf(k.replace(/\+\d+$/, ""));
    return i < 0 ? -1 : i;
  };
  const order = [...keys].sort((a, b) => rank(a) - rank(b) || keys.indexOf(b) - keys.indexOf(a));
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

/**
 * The toolbar above the pages, as Google Docs' (see the module's comment), in one row: groups that
 * don't fit go, from the right, into the ⋮ menu at its end, so its height (and the pages under
 * it) never moves. A WAI-ARIA toolbar: one Tab stop, the arrows between its controls, Escape back
 * to the document.
 */
export const FixedToolbar = ({
  view,
  end,
  actions,
}: {
  view: EditorView;
  end?: ReactNode;
  actions: ToolbarActions;
}) => {
  useViewFrame(view);
  const stamp = stampOf(
    view,
    view.plugins.flatMap((p) => p.toolbar ?? []),
  );
  const bar = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  /** The groups in the ⋮ menu, by key: what the row has no room for. */
  const [hidden, setHidden] = useState<readonly string[]>([]);
  /** Each group's width by key, as last measured in the row. */
  const widths = useRef(new Map<string, number>());
  /** The control that is the toolbar's Tab stop: the one last focused. */
  const stop = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const controls = () => [...(bar.current?.querySelectorAll<HTMLButtonElement | HTMLInputElement>(CONTROLS) ?? [])];
  const rove = (to?: HTMLButtonElement | HTMLInputElement) => {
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
  };
  // After every render: a selection enables and disables controls.
  useLayoutEffect(rove);
  // How many groups fit: measured after every render (a group's width changes with what it shows) and
  // when the toolbar's width does.
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    // Without its separator: the first shown has none, wherever it was.
    for (const g of el.querySelectorAll<HTMLElement>(":scope > .tse-group[data-group]"))
      widths.current.set(
        g.dataset.group as string,
        g.getBoundingClientRect().width + (g.querySelector(".tse-separator") ? 0 : 11),
      );
    const keys = (el.dataset.groups ?? "").split(" ").filter(Boolean);
    const next = groupsToHide(keys, widths.current, el.clientWidth);
    setHidden((h) => (h.join(" ") === next.join(" ") ? h : next));
  }, []);
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [measure]);
  // A popover's keys and focus come here too, through React's tree: only the toolbar's own controls count.
  const own = (target: EventTarget) => controls().includes(target as HTMLButtonElement);
  const onFocus = (e: ReactFocusEvent) => {
    if (own(e.target)) rove(e.target as HTMLButtonElement);
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!own(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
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
  };
  return (
    <div
      ref={bar}
      className="tse-toolbar tse-fixed"
      role="toolbar"
      aria-label="Formatting"
      aria-orientation="horizontal"
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      <FixedToolbarItems
        view={view}
        stamp={stamp}
        actions={actions}
        hidden={hidden}
        rowRef={row}
        zoom={actions.zoom}
        paint={!!actions.paint}
      />
      {end && <div className="tse-fixed-end">{end}</div>}
    </div>
  );
};

/** A control of the fixed toolbar, by its key, and the group it is in by default. */
interface Control {
  key: string;
  group: string;
  node: ReactNode;
}

/** The fixed toolbar's controls at the view's state, in groups: the built-in tools, then the plugins' items by group. */
const controlsOf = (view: EditorView, actions: ToolbarActions): Control[][] => {
  const items = view.plugins.flatMap((p) => p.toolbar ?? []);
  const inserts = view.plugins.flatMap((p) => p.insert ?? []);
  const byGroup = grouped(items, FIXED_ORDER);
  // The image sits with the link, as Google Docs' insert buttons do.
  const image: Control = { key: "image", group: "insert", node: <ImageMenu actions={actions} view={view} /> };
  const groups: Control[][] = [
    // The insert menu first, where Google Docs' Insert menu is: a question, a table or an equation is
    // what a teacher adds most, so it never goes into the ⋮ menu.
    ...(inserts.length > 0 ? [[{ key: "add", group: "add", node: <InsertMenu view={view} items={inserts} /> }]] : []),
    [
      {
        key: "search",
        group: "tools",
        node: (
          <Button
            label="Search the document"
            icon="search"
            shortcut={["Mod-f", REPLACE_KEY]}
            onClick={() => actions.find(false)}
          />
        ),
      },
      {
        key: "undo",
        group: "tools",
        node: (
          <Button
            label="Undo"
            icon="undo"
            shortcut="Mod-z"
            disabled={!view.history.canUndo}
            onClick={() => view.undo()}
          />
        ),
      },
      {
        key: "redo",
        group: "tools",
        node: (
          <Button
            label="Redo"
            icon="redo"
            shortcut="Mod-Shift-z"
            disabled={!view.history.canRedo}
            onClick={() => view.redo()}
          />
        ),
      },
      {
        key: "print",
        group: "tools",
        node: (
          <Button label="Print" icon="printer" shortcut="Mod-p" disabled={actions.printing} onClick={actions.print} />
        ),
      },
      { key: "paint", group: "tools", node: <PaintButton actions={actions} /> },
    ],
    [{ key: "zoom", group: "zoom", node: <ZoomMenu actions={actions} /> }],
  ];
  let inserted = false;
  for (const group of byGroup) {
    const key = group[0]?.group ?? group[0]?.key ?? String(groups.length);
    const isInsert = key === "insert";
    // The insert buttons where the insert group would be, if no plugin item has it.
    if (!inserted && !isInsert && FIXED_ORDER.indexOf(key) > FIXED_ORDER.indexOf("insert")) {
      groups.push([image]);
      inserted = true;
    }
    groups.push([
      ...group.map((item) => ({ key: item.key, group: key, node: <Item key={item.key} item={item} view={view} /> })),
      ...(isInsert ? [image] : []),
    ]);
    if (isInsert) inserted = true;
  }
  if (!inserted) groups.push([image]);
  return groups;
};

/**
 * The layout of the fixed toolbar's controls: groups of keys, in order, with a separator between
 * groups. The editor's own: `add` (the Insert menu), `search`, `undo`, `redo`, `print`, `paint`,
 * `zoom` and `image`; the plugins' items by their `key` (`styles`, `font`, `size`, `strong`, `emph`,
 * `underline`, `color`, `highlight`, `link`, `align`, `list`, `enum`, `outdent`, `indent`,
 * `clear-formatting`, `strike`, `sub`, `super`, and a plugin's own).
 * @beta
 */
export type ToolbarLayout = readonly (readonly string[])[];

/** The fixed toolbar's groups: its controls by default, or laid out as the app's `layout` says. */
const groupsOf = (view: EditorView, actions: ToolbarActions): { key: string; content: ReactNode }[] => {
  const defaults = controlsOf(view, actions);
  const layout = actions.layout;
  const groups = layout
    ? arrange(defaults, typeof layout === "function" ? layout(defaults.map((g) => g.map((c) => c.key))) : layout)
    : defaults;
  return groups.map((g, i) => ({
    // A group by the default group of its first control (which goes into the ⋮ menu when), once each.
    key:
      groups.findIndex((o) => o[0]?.group === g[0]?.group) === i
        ? (g[0] as Control).group
        : `${(g[0] as Control).group}+${i}`,
    content: (
      <>
        {g.map((c) => (
          <Fragment key={c.key}>{c.node}</Fragment>
        ))}
      </>
    ),
  }));
};

/** The controls in the groups `layout` names, in its order: unknown keys, repeats and empty groups left out. */
const arrange = (defaults: Control[][], layout: ToolbarLayout): Control[][] => {
  const byKey = new Map(defaults.flat().map((c) => [c.key, c]));
  const used = new Set<string>();
  const out: Control[][] = [];
  for (const keys of layout) {
    const group = keys.flatMap((k) => {
      const c = byKey.get(k);
      if (!c || used.has(k)) return [];
      used.add(k);
      return [c];
    });
    if (group.length) out.push(group);
  }
  return out;
};

const FixedToolbarItems = memo(function FixedToolbarItems({
  view,
  actions,
  hidden,
  rowRef,
}: {
  view: EditorView;
  stamp: string;
  actions: ToolbarActions;
  hidden: readonly string[];
  rowRef: RefObject<HTMLDivElement | null>;
  /** What the actions show, so a change renders the items again. */
  zoom: ToolbarActions["zoom"];
  paint: boolean;
}) {
  const groups = groupsOf(view, actions);
  const shown = groups.filter((g) => !hidden.includes(g.key));
  const more = groups.filter((g) => hidden.includes(g.key));
  return (
    <div ref={rowRef} className="tse-fixed-items" data-groups={groups.map((g) => g.key).join(" ")}>
      {shown.map((g, i) => (
        <div key={g.key} className="tse-group" data-group={g.key}>
          {i > 0 && <Separator />}
          {g.content}
        </div>
      ))}
      {more.length > 0 && <MoreMenu view={view} groups={more} />}
    </div>
  );
});

/** The ⋮ button and the row of what didn't fit, as Google Docs opens it under the toolbar. */
const MoreMenu = ({ view, groups }: { view: EditorView; groups: { key: string; content: ReactNode }[] }) => {
  const { open, button, close, toggle, anchor } = usePopup();
  const latest = useRef({ open, toggle });
  latest.current = { open, toggle };
  const row = useRef<HTMLDivElement>(null);
  /** Opened from the keys (the button had the focus): the focus goes into its row. */
  const fromKeys = useRef(false);
  /** The row's controls, not those of the popups opened from it (another layer). */
  const controls = () => [
    ...(row.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input.tse-size-field") ?? []),
  ];
  useEffect(() => {
    if (!open || !fromKeys.current) return;
    fromKeys.current = false;
    const frame = requestAnimationFrame(() =>
      row.current?.querySelector<HTMLElement>("button:not(:disabled), input.tse-size-field")?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [open]);
  useEffect(() => {
    const show = () => {
      if (!latest.current.open) latest.current.toggle();
    };
    overflows.set(view, show);
    return () => {
      if (overflows.get(view) === show) overflows.delete(view);
    };
  }, [view]);
  return (
    <div className="tse-group tse-more">
      <Separator />
      <Button
        label="More"
        icon="ellipsis-vertical"
        buttonRef={button}
        expanded={open}
        onClick={() => {
          fromKeys.current = button.current?.ownerDocument.activeElement === button.current;
          toggle();
        }}
      />
      {open && (
        <Popover anchor={anchor} onClose={close} ignore={button} role="presentation" className="tse-overflow">
          {/* A toolbar of its own: the arrows between its controls, Tab out (Escape is the popover's). */}
          <div
            ref={row}
            className="tse-toolbar"
            role="toolbar"
            aria-label="More formatting"
            onKeyDown={(e) => {
              const all = controls();
              const at = all.indexOf(e.target as HTMLElement);
              if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
              const n = all.length;
              if (e.key === "ArrowRight") all[(at + 1) % n]?.focus();
              else if (e.key === "ArrowLeft") all[(at + n - 1) % n]?.focus();
              else if (e.key === "Home") all[0]?.focus();
              else if (e.key === "End") all[n - 1]?.focus();
              else if (e.key === "Tab") return close();
              else return;
              e.preventDefault();
            }}
          >
            {groups.map((g, i) => (
              <Fragment key={g.key}>
                {i > 0 && <Separator />}
                {g.content}
              </Fragment>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
};

/** Between the floating toolbar and the selection's line. */
const GAP = 10;

/**
 * The toolbar over a text selection (Plate's floating toolbar), while the editor has focus: above
 * its first line and clear of it, centred on it; below its last line where there is no room above,
 * under the fixed toolbar; never over the bar of the component the selection is in. It comes once
 * the pointer is released (not under a drag going up), is hidden while the selection is scrolled
 * out of view, and stays inside the editor's box.
 */
export const FloatingToolbar = ({ view, extra }: { view: EditorView; extra?: ReactNode }) => {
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
  const items = view.plugins.flatMap((p) => p.floating ?? []);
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
      setStyle({ left: x, top: y, maxWidth, ...(out ? { visibility: "hidden" } : {}) });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [show, view, view.state, view.layout]);
  if (!show || items.length === 0) return null;
  return (
    <Layer>
      <Held.Provider value={hold}>
        <div
          ref={ref}
          className="tse-toolbar tse-floating"
          role="toolbar"
          aria-label="Selection"
          style={style ?? { visibility: "hidden", left: 0, top: 0 }}
        >
          {extra}
          {grouped(items, FIXED_ORDER).map((group, i) => (
            <Fragment key={group[0]?.key ?? i}>
              {(i > 0 || extra) && <Separator />}
              {group.map((item) => (
                <Item key={item.key} item={item} view={view} />
              ))}
            </Fragment>
          ))}
        </div>
      </Held.Provider>
    </Layer>
  );
};

/**
 * The plugins' switches (edu's "Show answers"), at the fixed toolbar's end: each sets an input of
 * the document while it is on, so what it shows (the answers) is on the pages, to edit there. It is
 * on whenever the document's input has its value, whoever set it (the app's `inputs` too).
 */
export const Switches = ({
  view,
  inputs,
  onChange,
}: {
  view: EditorView;
  /** The document's inputs now, by name. */
  inputs: Record<string, string>;
  /** A switch turned on (`value`) or off. */
  onChange: (input: string, on: boolean, value: string) => void;
}) => {
  const switches = view.plugins.flatMap((p) => p.switches ?? []);
  return (
    <>
      {switches.map((s) => {
        const value = s.value ?? "true";
        const active = inputs[s.input] === value;
        return (
          // An icon where it has one, its name in the tooltip: the fixed toolbar's row has little room.
          <Button
            key={s.input}
            label={s.label}
            icon={s.icon}
            active={active}
            onClick={() => onChange(s.input, !active, value)}
          >
            {s.icon ? undefined : s.label}
          </Button>
        );
      })}
    </>
  );
};
