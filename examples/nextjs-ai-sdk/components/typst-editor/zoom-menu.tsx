"use client";

// The zoom menu: Fit (the editor's width), or a percentage of the pages' size.

import { type TypstEditorController, ZOOMS, zoomLabel } from "@typstream/editor-react";
import { Caret, EditorMenuContent, Hint, ToolButton, usePopup } from "@/components/typst-editor/editor-ui";
import {
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ZoomMenu({ editor }: { editor: TypstEditorController }) {
  const { open, setOpen, close, actionsRef, finalFocus } = usePopup();
  const current = zoomLabel(editor.zoom);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen} actionsRef={actionsRef}>
      <Hint label="Zoom">
        <DropdownMenuTrigger
          render={
            <ToolButton label="Zoom" name="Zoom" aria-description={current} className="w-[66px] justify-start px-2">
              <span>{current}</span>
              <Caret />
            </ToolButton>
          }
        />
      </Hint>
      <EditorMenuContent finalFocus={finalFocus} onClose={close} aria-label="Zoom">
        <DropdownMenuRadioGroup value={String(editor.zoom)}>
          {ZOOMS.map((z) => (
            <DropdownMenuRadioItem key={String(z)} value={String(z)} closeOnClick onClick={() => editor.setZoom(z)}>
              {zoomLabel(z)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </EditorMenuContent>
    </DropdownMenu>
  );
}
