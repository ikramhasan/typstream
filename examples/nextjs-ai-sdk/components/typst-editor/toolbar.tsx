"use client";

// The toolbar above the pages, composed as Word's ribbon: tabs (`<ToolbarTab>`) over a panel of
// groups (`<ToolbarGroup>`), each a row of buttons or two (`<ToolbarStack>` of `<ToolbarRow>`s), with
// large buttons (`large`) two rows tall; your own controls in `<ToolbarEnd>`, by the tabs. The panel
// keeps its height whatever the editor's width: the groups that don't fit go, least used first, into
// a ⋮ menu at its end. A WAI-ARIA toolbar: one Tab stop, the arrows between its controls, Escape back
// to the document, Alt+F10 to it from the document; the tabs are a tab list before it.
//
//   <FixedToolbar>
//     <ToolbarTab name="Home">
//       <ToolbarGroup name="history" label="Undo"><UndoButton /><RedoButton /></ToolbarGroup>
//       <ToolbarGroup name="font" label="Font">
//         <ToolbarStack>
//           <ToolbarRow><ItemButton item="font" /><FontSizeField /></ToolbarRow>
//           <ToolbarRow><MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" /></ToolbarRow>
//         </ToolbarStack>
//       </ToolbarGroup>
//     </ToolbarTab>
//     <ToolbarTab name="Insert">…</ToolbarTab>
//     <ToolbarEnd><Button onClick={save}>Save</Button></ToolbarEnd>
//   </FixedToolbar>
//
// Without `<ToolbarTab>`s, the groups go straight in `<FixedToolbar>`: one panel, no tabs.

import {
  EditorReady,
  keepFocus,
  ToolbarScope,
  type ToolbarTabs,
  useFixedToolbar,
  useOverflowMenu,
  useToolbarEnd,
  useToolbarGroup,
  useToolbarTabs,
} from "@typstream/editor-react";
import { cn } from "cn";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useId,
  useLayoutEffect,
} from "react";
import { createPortal } from "react-dom";
import { EditorPopoverContent, Hint, ToolButton, ToolSeparator } from "@/components/typst-editor/editor-ui";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

// Word's ribbon: flat, the editor's whole width, the tabs and the groups on one surface, a line under it where the
// document starts. Opaque, so the pages scrolling under it don't show. Not on paper: the browser's own print (Ctrl+P
// is the editor's, the pages alone) has the pages only.
const BAR = "sticky top-0 z-30 mb-3 flex flex-col border-b border-border bg-muted print:hidden";
/** The panel the groups are in: two rows of buttons tall, on the bar's surface (its own colour for themes to read). */
const PANEL = "min-h-[72px] bg-muted";

const TabsContext = createContext<ToolbarTabs | null>(null);

/** The ⋮ button, and the row of what didn't fit, opened under the panel (`anchor`), not over its second row. */
function MoreMenu({ children, anchor }: { children: ReactNode; anchor: RefObject<HTMLElement | null> }) {
  const m = useOverflowMenu();
  return (
    <div className="flex flex-none items-center">
      <ToolSeparator className="h-auto self-stretch" />
      <Popover
        open={m.open}
        // A press outside it goes where it was pressed (the size field takes the focus): not back to the document.
        onOpenChange={(open, details) => (open ? !m.open && m.toggle() : m.close(details.reason !== "outside-press"))}
      >
        <Hint label="More">
          <PopoverTrigger
            render={<ToolButton ref={m.buttonRef} label="More" icon="ellipsis-vertical" aria-haspopup="true" />}
          />
        </Hint>
        <EditorPopoverContent
          finalFocus={false}
          initialFocus={false}
          anchor={anchor}
          align="end"
          className="w-auto max-w-(--available-width) rounded-xl bg-muted px-1.5 py-1.5 text-foreground"
        >
          {/* A toolbar of its own: the arrows between its controls, Tab out (Escape is the popover's). */}
          <div className="flex flex-wrap items-stretch gap-y-1.5" {...m.rowProps}>
            {children}
          </div>
        </EditorPopoverContent>
      </Popover>
    </div>
  );
}

/** The tab list: Word's Home, Insert, View; the arrows between them, a press leaves the caret in the document. */
function TabList({ tabs, panel, ids }: { tabs: ToolbarTabs; panel: string; ids: (name: string) => string }) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = tabs.names.indexOf(e.currentTarget.dataset.tab as string);
    const n = tabs.names.length;
    const to =
      e.key === "ArrowRight"
        ? (at + 1) % n
        : e.key === "ArrowLeft"
          ? (at + n - 1) % n
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? n - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    const name = tabs.names[to] as string;
    tabs.select(name);
    e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(name)}"]`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Toolbar" className="flex min-w-0 items-end gap-0.5 overflow-x-auto">
      {tabs.names.map((name) => {
        const selected = name === tabs.active;
        return (
          <button
            key={name}
            type="button"
            role="tab"
            id={ids(name)}
            data-tab={name}
            aria-selected={selected}
            aria-controls={panel}
            tabIndex={selected ? 0 : -1}
            onMouseDown={keepFocus}
            onClick={() => tabs.select(name)}
            onKeyDown={onKeyDown}
            className={cn(
              "relative rounded-md px-2.5 pt-1.5 pb-2.5 text-sm font-medium whitespace-nowrap text-foreground/70 outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              "after:absolute after:inset-x-2.5 after:bottom-1 after:h-[3px] after:rounded-full after:bg-current after:opacity-0 after:transition-opacity",
              "aria-selected:text-foreground aria-selected:after:opacity-100",
            )}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}

function Toolbar({ children, className, label }: FixedToolbarProps) {
  // A group's separator: its `mx-1.5` and `w-px`, and the group's `gap-px` (the measure's room for it).
  const t = useFixedToolbar({ separatorWidth: 14, ...(label ? { label } : {}) });
  const tabs = useToolbarTabs();
  const id = useId();
  const panel = `${id}-panel`;
  const ids = (name: string) => `${id}-tab-${name.replace(/\W/g, "-")}`;
  const hasTabs = tabs.names.length > 0;
  const end = (
    <div
      ref={t.endRef}
      data-slot="toolbar-end"
      className={cn("flex flex-none items-center gap-1 empty:hidden", hasTabs ? "ml-auto pb-1" : "py-1 pl-1.5")}
    />
  );
  return (
    <TabsContext.Provider value={tabs}>
      <div className={cn(BAR, className)} data-slot="toolbar-ribbon">
        {hasTabs && (
          <div className="flex items-end gap-2 px-2 pt-1">
            <TabList tabs={tabs} panel={panel} ids={ids} />
            {end}
          </div>
        )}
        <div
          id={panel}
          {...(hasTabs ? { role: "tabpanel", "aria-labelledby": tabs.active ? ids(tabs.active) : undefined } : {})}
        >
          <div className={cn(PANEL, "flex items-stretch px-1.5 text-foreground/85 select-none")} {...t.toolbarProps}>
            <div
              ref={t.rowRef}
              data-slot="toolbar-row"
              className="flex min-w-0 flex-auto items-stretch overflow-hidden py-1.5"
            >
              <ToolbarScope.Provider value={t.rowScope}>{children}</ToolbarScope.Provider>
              {t.overflow.length > 0 && (
                <MoreMenu anchor={t.toolbarProps.ref}>
                  {/* The same groups again: those in the ⋮ menu render here, the rest nothing. */}
                  <ToolbarScope.Provider value={t.overflowScope}>{children}</ToolbarScope.Provider>
                </MoreMenu>
              )}
            </div>
            {!hasTabs && end}
          </div>
        </div>
      </div>
    </TabsContext.Provider>
  );
}

export interface FixedToolbarProps {
  /** Its tabs (`<ToolbarTab>`), or its groups (`<ToolbarGroup>`) straight, and `<ToolbarEnd>`. */
  children?: ReactNode;
  className?: string;
  /** Its accessible name (default `Formatting`). */
  label?: string;
}

/** The toolbar above the pages; an empty ribbon of its height while the document opens. */
export function FixedToolbar(props: FixedToolbarProps) {
  return (
    <EditorReady
      fallback={
        <div aria-hidden="true" className={cn(BAR, props.className)}>
          <div className="h-[38px]" />
          <div className={PANEL} />
        </div>
      }
    >
      <Toolbar {...props} />
    </EditorReady>
  );
}

export interface ToolbarTabProps {
  /** Its name, on its tab: `Home`, `Insert`, `View`. */
  name: string;
  /** Its groups (`<ToolbarGroup>`). */
  children?: ReactNode;
}

/**
 * A tab of the fixed toolbar, as Word's Home or Insert: its groups show in the panel while it is the
 * tab chosen (the first, until another is). Tabs are listed in the order they are in.
 */
export function ToolbarTab({ name, children }: ToolbarTabProps) {
  const tabs = useContext(TabsContext);
  const scope = useContext(ToolbarScope);
  // Listed once: from the row, not from the ⋮ menu, which renders the same tabs again.
  const lists = scope?.location === "row";
  const register = tabs?.register;
  useLayoutEffect(() => (register && lists ? register(name) : undefined), [register, lists, name]);
  if (tabs && tabs.active !== name) return null;
  return <>{children}</>;
}

export interface ToolbarGroupProps {
  /**
   * Its name: what the ⋮ menu hides it by. The editor's own (`add`, `history`, `tools`, `clipboard`,
   * `zoom`, `styles`, `font`, `size`, `marks`, `color`, `insert`, `paragraph`, `align`, `list`, `indent`,
   * `clear`, `case`, `sort`, `script`, `editing`) go in order of use; another name goes first unless it
   * has a `priority`.
   */
  name: string;
  /** What a screen reader calls it (`Font`, `Paragraph`): Word's group names. */
  label?: string;
  /** How long it stays in the row: higher stays longer (the editor's own are 0 to 19). */
  priority?: number;
  children?: ReactNode;
  className?: string;
}

/**
 * A group of a toolbar's buttons, a separator before it: in the row while it fits, in the ⋮ menu
 * when it doesn't. Its buttons in a row, or in a `<ToolbarStack>` of rows. In the floating toolbar
 * too (which has no ⋮ menu).
 */
export function ToolbarGroup({ name, label, priority, children, className }: ToolbarGroupProps) {
  const g = useToolbarGroup(name, priority);
  const floating = useContext(ToolbarScope)?.location === "floating";
  if (!g.render) return null;
  return (
    <div
      {...(label ? { role: "group", "aria-label": label } : {})}
      className={cn(
        // Nothing in it (an image menu without uploads, no plugin's components): not even its separator.
        "flex flex-none items-center gap-px empty:hidden has-[>[data-slot=separator]:only-child]:hidden",
        className,
      )}
      {...g.props}
    >
      {g.show && (
        <>
          {!g.first && <ToolSeparator className={floating ? undefined : "mx-1.5 h-auto self-stretch"} />}
          {children}
        </>
      )}
    </div>
  );
}

/** A group's rows of small buttons, one over the other, as Word's Font and Paragraph groups have two. */
export function ToolbarStack({ children, className }: { children?: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col justify-center gap-0.5", className)}>{children}</div>;
}

/** A row of buttons in a `<ToolbarStack>`. */
export function ToolbarRow({ children, className }: { children?: ReactNode; className?: string }) {
  return <div className={cn("flex items-center gap-px", className)}>{children}</div>;
}

/** Controls at the fixed toolbar's end, by its tabs (the plugins' switches, Done, Save): never in the ⋮ menu. */
export function ToolbarEnd({ children }: { children?: ReactNode }) {
  const end = useToolbarEnd();
  return end ? createPortal(children, end) : null;
}
