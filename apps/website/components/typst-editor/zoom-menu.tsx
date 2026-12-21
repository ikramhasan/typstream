"use client";

// The zoom menu: Fit (the editor's width), or a percentage of the pages' size. And a button for one
// zoom (`<ZoomButton zoom={1} />`: Word's 100%, `zoom="fit"`: its Page Width).

import { useEditorRef, ZOOMS, type Zoom, zoomLabel } from "@typstream/editor-react";
import { Caret, EditorMenuContent, Hint, HintButton, ToolButton, usePopup } from "@/components/typst-editor/editor-ui";
import {
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** A button that sets one zoom, pressed while the pages are at it (`large`: a ribbon's large button). */
export function ZoomButton({
  zoom,
  label,
  icon,
  large,
}: {
  zoom: Zoom;
  label?: string;
  icon?: string;
  large?: boolean;
}) {
  const editor = useEditorRef();
  return (
    <HintButton
      label={label ?? (zoom === "fit" ? "Page width" : zoomLabel(zoom))}
      icon={icon ?? (zoom === "fit" ? "scan" : "file-text")}
      large={large}
      pressed={editor.zoom === zoom}
      onClick={() => editor.setZoom(zoom)}
    />
  );
}

/** The zoom menu (`large`: a ribbon's Zoom button, the zoom under its icon). */
export function ZoomMenu({ large }: { large?: boolean }) {
  const editor = useEditorRef();
  const { open, setOpen, close, actionsRef, finalFocus } = usePopup();
  const current = zoomLabel(editor.zoom);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen} actionsRef={actionsRef}>
      <Hint label="Zoom">
        <DropdownMenuTrigger
          render={
            large ? (
              <ToolButton large label="Zoom" name="Zoom" icon="zoom-in" aria-description={current} className="min-w-14">
                {current}
                <Caret />
              </ToolButton>
            ) : (
              <ToolButton label="Zoom" name="Zoom" aria-description={current} className="w-[66px] justify-start px-2">
                <span>{current}</span>
                <Caret />
              </ToolButton>
            )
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
