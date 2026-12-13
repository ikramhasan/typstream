"use client";

// The toolbar over a text selection (Plate's floating toolbar): above the selection's first line and
// clear of it, below its last where there is no room above, never over the component's bar; it comes
// once the pointer is released and stays while a popover of its own (the link's field) is open.

import { type EditorView, FloatingHold, useFloatingToolbar } from "@typstream/editor-react";
import { Fragment, type ReactNode } from "react";
import { EditorLayer, ToolSeparator } from "@/components/typst-editor/editor-ui";
import { ToolbarItemControl } from "@/components/typst-editor/toolbar-item";

export function FloatingToolbar({
  view,
  start,
}: {
  view: EditorView;
  /** At its start (an "Ask AI" button). */
  start?: ReactNode;
}) {
  const f = useFloatingToolbar(view);
  if (!f.show) return null;
  return (
    <EditorLayer>
      <FloatingHold.Provider value={f.hold}>
        <div
          className="z-50 flex animate-in flex-wrap items-center gap-px rounded-lg bg-popover p-0.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 fade-in-0"
          {...f.toolbarProps}
        >
          {start}
          {f.groups.map((group, i) => (
            <Fragment key={group[0]?.key ?? i}>
              {(i > 0 || start) && <ToolSeparator />}
              {group.map((item) => (
                <ToolbarItemControl key={item.key} item={item} view={view} />
              ))}
            </Fragment>
          ))}
        </div>
      </FloatingHold.Provider>
    </EditorLayer>
  );
}
