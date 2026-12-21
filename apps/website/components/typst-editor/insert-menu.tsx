"use client";

// The insert menu (the toolbar's Insert) and the slash menu (`/` where a word could start): the
// plugins' insert items (tables, equations, page breaks, a plugin's components), searchable by label,
// description, group and keywords. And a ribbon's Insert tab: a button for one item
// (`<InsertItemButton item="page-break" />`), a menu for each group of a plugin's items (edu's
// Questions, Answers, Blocks and Drawings: `<InsertGroupMenus />`), and Word's table grid (`<TablePicker />`).

import {
  type EditorCommand,
  type EditorView,
  type InsertItem,
  insertBlock,
  insertItemsOf,
  paneOf,
  placePopover,
  tableTemplate,
  useCommandButton,
  useEditorView,
  useInsertSearch,
  useKeepCaret,
  usePlacement,
  useSlashMenu,
} from "@typstream/editor-react";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { type KeyboardEvent, useMemo, useRef, useState } from "react";
import {
  Caret,
  EditorLayer,
  EditorMenuContent,
  EditorPopoverContent,
  Hint,
  HintButton,
  type ListEntry,
  PANEL,
  SEARCH_FIELD,
  SearchList,
  ToolButton,
  usePopup,
} from "@/components/typst-editor/editor-ui";
import { EditorIcon } from "@/components/typst-editor/icons";
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

const entriesOf = (items: readonly InsertItem[], insert: (item: InsertItem) => void): ListEntry[] =>
  items.map((i) => ({
    key: i.key,
    label: i.label,
    ...(i.description ? { description: i.description } : {}),
    ...(i.icon ? { icon: i.icon } : {}),
    ...(i.group ? { group: i.group } : {}),
    large: true,
    select: () => insert(i),
  }));

function InsertList({ onDone }: { onDone: () => void }) {
  const s = useInsertSearch(onDone);
  return (
    <>
      <input
        className={SEARCH_FIELD}
        placeholder="Search…"
        aria-label="Search what to insert"
        // biome-ignore lint/a11y/noAutofocus: the menu opened to type into it
        autoFocus
        value={s.query}
        onChange={(e) => s.setQuery(e.target.value)}
        onKeyDown={s.onKeyDown}
      />
      <SearchList
        listRef={s.listRef}
        entries={entriesOf(s.found, s.insert)}
        highlighted={s.highlighted}
        onHighlight={s.setHighlighted}
      />
    </>
  );
}

/** The toolbar's Insert button and its searchable menu (`large`: a ribbon's large button). */
export function InsertMenu({ large }: { large?: boolean }) {
  const view = useEditorView() as EditorView;
  const { open, setOpen, finalFocus } = usePopup();
  // The caret stays drawn where the item will go while the search has the keyboard.
  useKeepCaret(open);
  if (insertItemsOf(view).length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label="Insert">
        <PopoverTrigger
          render={
            large ? (
              <ToolButton large label="Insert" icon="plus" aria-haspopup="dialog">
                Insert
                <Caret />
              </ToolButton>
            ) : (
              <ToolButton label="Insert" aria-haspopup="dialog" className="gap-1 px-2">
                <Plus aria-hidden="true" />
                <span>Insert</span>
              </ToolButton>
            )
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={finalFocus} aria-label="Insert" className="flex max-h-[420px] w-72 flex-col">
        <InsertList onDone={() => setOpen(false)} />
      </EditorPopoverContent>
    </Popover>
  );
}

/**
 * The slash menu, at the caret while a `/` typed where a word could start has it open: what is typed
 * after the `/` filters it, Up, Down and Enter are its while it shows.
 */
export function SlashMenu() {
  const view = useEditorView() as EditorView;
  const m = useSlashMenu();
  const panel = useRef<HTMLDivElement>(null);
  const placed = usePlacement(() => {
    const a = m.anchor();
    const el = panel.current;
    if (!m.open || !a || !el) return null;
    const box = paneOf(view);
    return placePopover(a, { width: el.offsetWidth, height: el.offsetHeight }, box);
  });
  if (!m.open) return null;
  return (
    <EditorLayer>
      <div
        ref={panel}
        data-slot="editor-popup"
        className={cn(PANEL, "z-60 max-h-[min(420px,70vh)] w-72 gap-0 p-1")}
        style={placed ?? { opacity: 0, left: 0, top: 0 }}
      >
        <SearchList
          label="Insert"
          listRef={m.listRef}
          entries={entriesOf(m.found, m.insert)}
          highlighted={m.highlighted}
          onHighlight={m.setHighlighted}
        />
      </div>
    </EditorLayer>
  );
}

/** A command that does nothing: for a button whose item isn't there. */
const NOTHING: EditorCommand = () => null;

/**
 * A button for one of the plugins' insert items, by its key (`page-break`, `divider`, `equation`,
 * `inline-equation`): disabled where it can't go. Nothing where no plugin has it.
 */
export function InsertItemButton({
  item,
  label,
  icon,
  large,
}: {
  item: string;
  label?: string;
  icon?: string;
  large?: boolean;
}) {
  const view = useEditorView() as EditorView;
  const found = useMemo(() => insertItemsOf(view).find((i) => i.key === item) ?? null, [view, item]);
  const b = useCommandButton(found?.run ?? NOTHING);
  if (!found) return null;
  return (
    <HintButton
      label={label ?? found.label}
      icon={icon ?? found.icon}
      large={large}
      disabled={b.disabled}
      onClick={b.onClick}
    />
  );
}

/** A large button opening the insert items of one group (edu's Questions), each with what it is. */
export function InsertGroupMenu({ group, label, icon }: { group: string; label?: string; icon?: string }) {
  const view = useEditorView() as EditorView;
  const items = useMemo(() => insertItemsOf(view).filter((i) => i.group === group), [view, group]);
  const { open, setOpen, close, actionsRef, finalFocus } = usePopup();
  useKeepCaret(open);
  if (items.length === 0) return null;
  const name = label ?? group;
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen} actionsRef={actionsRef}>
      <Hint label={name}>
        <DropdownMenuTrigger
          render={
            <ToolButton large label={name} name={name} icon={icon ?? items[0]?.icon}>
              {name}
              <Caret />
            </ToolButton>
          }
        />
      </Hint>
      <EditorMenuContent finalFocus={finalFocus} onClose={close} aria-label={name} className="w-72">
        {items.map((i) => (
          <DropdownMenuItem
            key={i.key}
            onClick={() => {
              view.run(i.run);
              view.focus();
            }}
            className="items-start gap-2.5 py-1.5 [&_svg]:mt-0.5 [&_svg]:size-4"
          >
            <EditorIcon name={i.icon} />
            <span className="flex flex-col gap-0.5">
              <span>{i.label}</span>
              {i.description && <span className="text-xs text-muted-foreground">{i.description}</span>}
            </span>
          </DropdownMenuItem>
        ))}
      </EditorMenuContent>
    </DropdownMenu>
  );
}

/**
 * A large menu for each group of the plugins' insert items (edu's Questions, Answers, Blocks and
 * Drawings), in their order; not the editor's own (`Basic`: tables, equations, breaks), which a
 * ribbon has buttons for.
 */
/** Icons for the groups edu's components are in; another group takes its first item's. */
const GROUP_ICONS: Record<string, string> = {
  Questions: "circle-help",
  Answers: "pen-line",
  Blocks: "info",
  Drawings: "shapes",
};

export function InsertGroupMenus({ except = ["Basic"] }: { except?: readonly string[] }) {
  const view = useEditorView() as EditorView;
  const groups = useMemo(
    () => [...new Set(insertItemsOf(view).flatMap((i) => (i.group && !except.includes(i.group) ? [i.group] : [])))],
    [view, except],
  );
  return (
    <>
      {groups.map((g) => (
        <InsertGroupMenu key={g} group={g} icon={GROUP_ICONS[g]} />
      ))}
    </>
  );
}

const GRID_ROWS = 8;
const GRID_COLUMNS = 10;
/** The grid's cells, row by row. */
const CELLS = Array.from({ length: GRID_ROWS * GRID_COLUMNS }, (_, i) => {
  const row = Math.floor(i / GRID_COLUMNS) + 1;
  const column = (i % GRID_COLUMNS) + 1;
  return { row, column, key: `${row}x${column}` };
});

/**
 * Word's Table button: a grid to pick the table's size from, the pointer or the arrows over it, a
 * press or Enter inserting it (its first row a header).
 */
export function TablePicker({ large }: { large?: boolean }) {
  const view = useEditorView() as EditorView;
  const { open, setOpen, finalFocus } = usePopup();
  const [size, setSize] = useState({ rows: 2, columns: 3 });
  useKeepCaret(open);
  const insert = (rows: number, columns: number) => {
    setOpen(false);
    view.run(insertBlock(tableTemplate(rows, columns)));
    view.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
    };
    if (e.key === "Enter" || e.key === " ") insert(size.rows, size.columns);
    else if (step[e.key]) {
      const [r, c] = step[e.key] as [number, number];
      setSize((s) => ({
        rows: Math.min(GRID_ROWS, Math.max(1, s.rows + r)),
        columns: Math.min(GRID_COLUMNS, Math.max(1, s.columns + c)),
      }));
    } else return;
    e.preventDefault();
  };
  const caption = `${size.columns} × ${size.rows} table`;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setSize({ rows: 2, columns: 3 });
        setOpen(next);
      }}
    >
      <Hint label="Table">
        <PopoverTrigger
          render={
            <ToolButton label="Table" name="Table" icon="table" large={large} aria-haspopup="dialog">
              {large ? (
                <>
                  Table
                  <Caret />
                </>
              ) : undefined}
            </ToolButton>
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={finalFocus} aria-label="Insert a table" className="w-auto gap-2 p-2.5">
        <div className="text-xs font-medium" aria-live="polite">
          {caption}
        </div>
        <fieldset
          aria-label={`Table size: ${caption}`}
          aria-description="The arrows change the size, Enter inserts the table."
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the grid takes the arrows and Enter
          tabIndex={0}
          // biome-ignore lint/a11y/noAutofocus: the popover opened to pick a size
          autoFocus
          onKeyDown={onKeyDown}
          className="m-0 grid min-w-0 gap-[3px] rounded-sm border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{ gridTemplateColumns: `repeat(${GRID_COLUMNS}, 16px)` }}
        >
          {CELLS.map(({ row, column, key }) => {
            const on = row <= size.rows && column <= size.columns;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: the grid around it takes the keys
              // biome-ignore lint/a11y/useKeyWithClickEvents: the grid around it takes the keys
              <div
                key={key}
                className={cn(
                  "size-4 rounded-[2px] border",
                  on ? "border-primary bg-primary/25" : "border-foreground/25 bg-background",
                )}
                onMouseEnter={() => setSize({ rows: row, columns: column })}
                onClick={() => insert(row, column)}
              />
            );
          })}
        </fieldset>
      </EditorPopoverContent>
    </Popover>
  );
}
