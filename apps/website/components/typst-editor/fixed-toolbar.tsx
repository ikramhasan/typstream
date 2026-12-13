"use client";

// The toolbar above the pages, laid out as Google Docs' is: Insert, search, undo, redo, print and
// paint format, zoom, the text style, the font and its size, bold, italic, underline and the colours,
// link and image, alignment, lists, indentation and clear formatting. In one row: what doesn't fit
// goes, least used first, into a ⋮ menu at its end. A WAI-ARIA toolbar: one Tab stop, the arrows
// between its controls, Escape back to the document, Alt+F10 to it from the document.

import {
  type EditorView,
  REPLACE_KEY,
  type ToolbarControl,
  type ToolbarGroup,
  type ToolbarLayout,
  type TypstEditorController,
  useFixedToolbar,
  useOverflowMenu,
} from "@typstream/editor-react";
import { cn } from "cn";
import { Fragment, memo, type ReactNode } from "react";
import { EditorPopoverContent, Hint, HintButton, ToolButton, ToolSeparator } from "@/components/typst-editor/editor-ui";
import { ImageMenu } from "@/components/typst-editor/image-menu";
import { InsertMenu } from "@/components/typst-editor/insert-menu";
import { ToolbarItemControl } from "@/components/typst-editor/toolbar-item";
import { ZoomMenu } from "@/components/typst-editor/zoom-menu";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

/** A control of the fixed toolbar: a plugin's item, or one of the editor's own tools. */
function Control({
  control,
  editor,
  view,
}: {
  control: ToolbarControl;
  editor: TypstEditorController;
  view: EditorView;
}) {
  if (control.item) return <ToolbarItemControl item={control.item} view={view} />;
  switch (control.key) {
    case "add":
      return <InsertMenu view={view} />;
    case "search":
      return (
        <HintButton
          label="Search the document"
          icon="search"
          shortcut={["Mod-f", REPLACE_KEY]}
          onClick={() => editor.openFind(false)}
        />
      );
    case "undo":
      return (
        <HintButton
          label="Undo"
          icon="undo"
          shortcut="Mod-z"
          disabled={!view.history.canUndo}
          onClick={() => view.undo()}
        />
      );
    case "redo":
      return (
        <HintButton
          label="Redo"
          icon="redo"
          shortcut="Mod-Shift-z"
          disabled={!view.history.canRedo}
          onClick={() => view.redo()}
        />
      );
    case "print":
      return (
        <HintButton label="Print" icon="printer" shortcut="Mod-p" disabled={editor.printing} onClick={editor.print} />
      );
    case "paint":
      // A click picks up the selection's format for one use; a double click keeps it for many (the
      // second click of a double click puts it down, the double click picks it up to keep).
      return (
        <HintButton
          label="Paint format"
          icon="paint-roller"
          shortcut={["Mod-Alt-c", "Mod-Alt-v"]}
          pressed={!!editor.paint}
          onClick={() => editor.togglePaint(false)}
          onDoubleClick={() => {
            if (!editor.paint) editor.togglePaint(true);
          }}
        />
      );
    case "zoom":
      return <ZoomMenu editor={editor} />;
    case "image":
      return <ImageMenu editor={editor} />;
    default:
      return null;
  }
}

function Controls({
  controls,
  editor,
  view,
}: {
  controls: readonly ToolbarControl[];
  editor: TypstEditorController;
  view: EditorView;
}) {
  return (
    <>
      {controls.map((c) => (
        <Control key={c.key} control={c} editor={editor} view={view} />
      ))}
    </>
  );
}

/** The ⋮ button and the row of what didn't fit, as Google Docs opens it under the toolbar. */
function MoreMenu({
  editor,
  view,
  groups,
}: {
  editor: TypstEditorController;
  view: EditorView;
  groups: readonly ToolbarGroup[];
}) {
  const m = useOverflowMenu(view);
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
            {groups.map((g, i) => (
              <Fragment key={g.key}>
                {i > 0 && <ToolSeparator />}
                <Controls controls={g.controls} editor={editor} view={view} />
              </Fragment>
            ))}
          </div>
        </EditorPopoverContent>
      </Popover>
    </div>
  );
}

const Row = memo(
  function Row({ editor, t }: { editor: TypstEditorController; stamp: string; t: ReturnType<typeof useFixedToolbar> }) {
    const view = editor.view as EditorView;
    return (
      <div ref={t.rowRef} data-slot="toolbar-row" className="flex min-w-0 flex-auto items-center overflow-hidden py-1">
        {t.shown.map((g, i) => (
          <div key={g.key} className="flex flex-none items-center gap-px" {...t.groupProps(g.key)}>
            {i > 0 && <ToolSeparator />}
            <Controls controls={g.controls} editor={editor} view={view} />
          </div>
        ))}
        {t.overflow.length > 0 && <MoreMenu editor={editor} view={view} groups={t.overflow} />}
      </div>
    );
  },
  // Again only when what it shows changes: not on every key.
  (a, b) =>
    a.stamp === b.stamp &&
    a.editor.uploadImage === b.editor.uploadImage &&
    a.editor.imageByUrl === b.editor.imageByUrl &&
    a.t.shown.length === b.t.shown.length &&
    a.t.overflow.map((g) => g.key).join() === b.t.overflow.map((g) => g.key).join(),
);

/** The plugins' switches (edu's "Show answers"): each sets an input of the document while it is on. */
export function Switches({ editor }: { editor: TypstEditorController }) {
  return (
    <>
      {editor.switches.map((s) => (
        // An icon where it has one, its name in the tooltip: the row has little room.
        <HintButton key={s.input} label={s.label} icon={s.icon} pressed={s.active} onClick={s.toggle}>
          {s.icon ? undefined : s.label}
        </HintButton>
      ))}
    </>
  );
}

export interface FixedToolbarProps {
  editor: TypstEditorController;
  /** Which controls it shows, in which groups and order (see `ToolbarLayout`). */
  layout?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout);
  /** At its end: the plugins' switches, then the app's own buttons (Done, Save). */
  end?: ReactNode;
  className?: string;
}

export function FixedToolbar({ editor, layout, end, className }: FixedToolbarProps) {
  const t = useFixedToolbar(editor, { layout, separatorWidth: 9 });
  if (!editor.view) return <div className={cn("sticky top-0 z-30 mb-3 min-h-10 rounded-3xl bg-muted", className)} />;
  return (
    <div
      className={cn(
        "sticky top-0 z-30 mb-3 flex min-h-10 items-center rounded-3xl bg-muted px-1 text-foreground/80 select-none",
        className,
      )}
      {...t.toolbarProps}
    >
      <Row editor={editor} stamp={t.stamp} t={t} />
      {(end || editor.switches.length > 0) && (
        <div data-slot="toolbar-end" className="flex flex-none items-center gap-px py-1 pl-1.5">
          <Switches editor={editor} />
          {end}
        </div>
      )}
    </div>
  );
}
