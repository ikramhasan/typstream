"use client";

// The insert menu (the toolbar's Insert) and the slash menu (`/` where a word could start): the
// plugins' insert items (tables, equations, page breaks, a plugin's components), searchable by label,
// description, group and keywords.

import {
  type EditorView,
  type InsertItem,
  insertItemsOf,
  placePopover,
  type TypstEditorController,
  useInsertSearch,
  useKeepCaret,
  usePlacement,
  useSlashMenu,
} from "@typstream/editor-react";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { useContext, useRef } from "react";
import {
  EditorLayer,
  EditorPane,
  EditorPopoverContent,
  Hint,
  type ListEntry,
  PANEL,
  SEARCH_FIELD,
  SearchList,
  ToolButton,
  usePopup,
} from "@/components/typst-editor/editor-ui";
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

function InsertList({ view, onDone }: { view: EditorView; onDone: () => void }) {
  const s = useInsertSearch(view, onDone);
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

/** The toolbar's Insert button and its searchable menu. */
export function InsertMenu({ view }: { view: EditorView }) {
  const { open, setOpen, finalFocus } = usePopup();
  // The caret stays drawn where the item will go while the search has the keyboard.
  useKeepCaret(view, open);
  if (insertItemsOf(view).length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label="Insert">
        <PopoverTrigger
          render={
            <ToolButton label="Insert" aria-haspopup="dialog" className="gap-1 px-2">
              <Plus aria-hidden="true" />
              <span>Insert</span>
            </ToolButton>
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={finalFocus} aria-label="Insert" className="flex max-h-[420px] w-72 flex-col">
        <InsertList view={view} onDone={() => setOpen(false)} />
      </EditorPopoverContent>
    </Popover>
  );
}

/**
 * The slash menu, at the caret while a `/` typed where a word could start has it open: what is typed
 * after the `/` filters it, Up, Down and Enter are its while it shows.
 */
export function SlashMenu({ editor }: { editor: TypstEditorController }) {
  const m = useSlashMenu(editor);
  const pane = useContext(EditorPane);
  const panel = useRef<HTMLDivElement>(null);
  const placed = usePlacement(() => {
    const a = m.anchor();
    const el = panel.current;
    if (!m.open || !a || !el) return null;
    const box = pane?.() ?? { left: 8, right: window.innerWidth - 8, top: 0, bottom: window.innerHeight };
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
