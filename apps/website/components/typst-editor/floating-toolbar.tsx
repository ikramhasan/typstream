"use client";

// The toolbar over a text selection (Plate's floating toolbar), composed: put `<ToolbarGroup>`s of
// buttons in it. Above the selection's first line and clear of it, below its last where there is no
// room above, never over the component's bar; it comes once the pointer is released and stays while a
// popover of its own (the link's field) is open.
//
//   <FloatingToolbar>
//     <AskAiButton />
//     <FloatingToolbarButtons />
//   </FloatingToolbar>

import { EditorReady, FloatingHold, ToolbarScope, useFloatingToolbar } from "@typstream/editor-react";
import type { ReactNode } from "react";
import { EditorLayer } from "@/components/typst-editor/editor-ui";

function Toolbar({ children }: { children?: ReactNode }) {
  const f = useFloatingToolbar();
  if (!f.show) return null;
  return (
    <EditorLayer>
      <FloatingHold.Provider value={f.hold}>
        <ToolbarScope.Provider value={f.scope}>
          <div
            className="z-40 flex flex-wrap items-center gap-px rounded-lg bg-popover p-0.5 text-popover-foreground shadow-md ring-1 ring-foreground/10"
            {...f.toolbarProps}
          >
            {children}
          </div>
        </ToolbarScope.Provider>
      </FloatingHold.Provider>
    </EditorLayer>
  );
}

export function FloatingToolbar({ children }: { children?: ReactNode }) {
  return (
    <EditorReady>
      <Toolbar>{children}</Toolbar>
    </EditorReady>
  );
}
