"use client";

// The toolbar above the pages, composed: put `<ToolbarGroup>`s of buttons in `<FixedToolbar>`, and
// your own controls at its end in `<ToolbarEnd>`. It keeps one row whatever the editor's width: the
// groups that don't fit go, least used first, into a ⋮ menu at its end. A WAI-ARIA toolbar: one Tab
// stop, the arrows between its controls, Escape back to the document, Alt+F10 to it from the document.
//
//   <FixedToolbar>
//     <ToolbarGroup name="history"><UndoButton /><RedoButton /></ToolbarGroup>
//     <ToolbarGroup name="marks"><MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" /></ToolbarGroup>
//     <ToolbarEnd><Button onClick={save}>Save</Button></ToolbarEnd>
//   </FixedToolbar>

import {
  EditorReady,
  ToolbarScope,
  useFixedToolbar,
  useOverflowMenu,
  useToolbarEnd,
  useToolbarGroup,
} from "@typstream/editor-react";
import { cn } from "cn";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { EditorPopoverContent, Hint, ToolButton, ToolSeparator } from "@/components/typst-editor/editor-ui";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

// Not on paper: the browser's own print (Ctrl+P is the editor's, the pages alone) has the pages only.
const BAR = "sticky top-0 z-30 mb-3 min-h-10 rounded-3xl bg-muted print:hidden";

/** The ⋮ button, and the row of what didn't fit, as Google Docs opens it under the toolbar. */
function MoreMenu({ children }: { children: ReactNode }) {
  const m = useOverflowMenu();
  return (
    <div className="flex flex-none items-center">
      <ToolSeparator />
      <Popover open={m.open} onOpenChange={(open) => (open ? !m.open && m.toggle() : m.close())}>
        <Hint label="More">
          <PopoverTrigger
            render={<ToolButton ref={m.buttonRef} label="More" icon="ellipsis-vertical" aria-haspopup="true" />}
          />
        </Hint>
        <EditorPopoverContent
          finalFocus={false}
          initialFocus={false}
          align="end"
          className="w-auto max-w-(--available-width) rounded-lg bg-muted px-1.5 py-1 text-foreground"
        >
          {/* A toolbar of its own: the arrows between its controls, Tab out (Escape is the popover's). */}
          <div className="flex flex-wrap items-center gap-y-1" {...m.rowProps}>
            {children}
          </div>
        </EditorPopoverContent>
      </Popover>
    </div>
  );
}

function Toolbar({ children, className, label }: FixedToolbarProps) {
  const t = useFixedToolbar(label ? { label } : {});
  return (
    <div className={cn(BAR, "flex items-center px-1 text-foreground/80 select-none", className)} {...t.toolbarProps}>
      <div ref={t.rowRef} data-slot="toolbar-row" className="flex min-w-0 flex-auto items-center overflow-hidden py-1">
        <ToolbarScope.Provider value={t.rowScope}>{children}</ToolbarScope.Provider>
        {t.overflow.length > 0 && (
          <MoreMenu>
            {/* The same groups again: those in the ⋮ menu render here, the rest nothing. */}
            <ToolbarScope.Provider value={t.overflowScope}>{children}</ToolbarScope.Provider>
          </MoreMenu>
        )}
      </div>
      <div
        ref={t.endRef}
        data-slot="toolbar-end"
        className="flex flex-none items-center gap-px py-1 pl-1.5 empty:hidden"
      />
    </div>
  );
}

export interface FixedToolbarProps {
  /** Its groups (`<ToolbarGroup>`) and `<ToolbarEnd>`. */
  children?: ReactNode;
  className?: string;
  /** Its accessible name (default `Formatting`). */
  label?: string;
}

/** The toolbar above the pages; an empty bar of its height while the document opens. */
export function FixedToolbar(props: FixedToolbarProps) {
  return (
    <EditorReady fallback={<div aria-hidden="true" className={cn(BAR, props.className)} />}>
      <Toolbar {...props} />
    </EditorReady>
  );
}

export interface ToolbarGroupProps {
  /**
   * Its name: what the ⋮ menu hides it by. The editor's own (`add`, `tools`, `zoom`, `styles`, `font`,
   * `size`, `marks`, `color`, `insert`, `align`, `list`, `indent`, `clear`, `script`) go in Google Docs'
   * order of use; another name goes first unless it has a `priority`.
   */
  name: string;
  /** How long it stays in the row: higher stays longer (the editor's own are 0 to 13). */
  priority?: number;
  children?: ReactNode;
  className?: string;
}

/**
 * A group of a toolbar's buttons, a separator before it: in the row while it fits, in the ⋮ menu
 * when it doesn't. In the floating toolbar too (which has no ⋮ menu).
 */
export function ToolbarGroup({ name, priority, children, className }: ToolbarGroupProps) {
  const g = useToolbarGroup(name, priority);
  if (!g.render) return null;
  return (
    <div className={cn("flex flex-none items-center gap-px", className)} {...g.props}>
      {g.show && (
        <>
          {!g.first && <ToolSeparator />}
          {children}
        </>
      )}
    </div>
  );
}

/** Controls at the fixed toolbar's end, past its groups (the plugins' switches, Done, Save): never in the ⋮ menu. */
export function ToolbarEnd({ children }: { children?: ReactNode }) {
  const end = useToolbarEnd();
  return end ? createPortal(children, end) : null;
}
