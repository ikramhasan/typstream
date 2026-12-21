"use client";

// The font size: − and + around a field with the size at the selection (the source's, else what the
// pages show), the sizes listed under it while it has the focus. Enter applies what was typed. The
// field alone (`<FontSizeField />`) for a ribbon, whose Grow and Shrink Font buttons step it.

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { keepFocus, type ToolbarItem, useFontSize, useToolbarItem } from "@typstream/editor-react";
import { useRef } from "react";
import { EditorPopoverContent, HintButton } from "@/components/typst-editor/editor-ui";

/** The font size field of the editor's size picker, without − and +: what a ribbon shows. */
export function FontSizeField() {
  const state = useToolbarItem("size");
  if (!state.item) return null;
  return <FontSize item={state.item} disabled={state.disabled} steppers={false} />;
}

export function FontSize({
  item,
  disabled,
  steppers = true,
}: {
  item: ToolbarItem;
  disabled?: boolean;
  /** − and + around the field (default); without them, the field alone. */
  steppers?: boolean;
}) {
  const s = useFontSize(item);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  return (
    <span ref={box} className="inline-flex items-center gap-px">
      {steppers && (
        <HintButton
          label="Decrease font size"
          icon="minus"
          shortcut="Mod-Shift-,"
          disabled={disabled}
          onClick={() => s.step(-1)}
        />
      )}
      <input
        ref={field}
        className="h-[26px] w-[38px] rounded border border-current/55 bg-transparent px-0.5 text-center text-sm outline-none focus:border-2 focus:border-primary disabled:opacity-40"
        aria-label={item.label}
        title={item.label}
        inputMode="decimal"
        disabled={disabled}
        value={s.value}
        onFocus={(e) => {
          e.currentTarget.select();
          s.setListOpen(true);
        }}
        onBlur={() => s.setListOpen(false)}
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={s.onKeyDown}
      />
      {steppers && (
        <HintButton
          label="Increase font size"
          icon="plus"
          shortcut="Mod-Shift-."
          disabled={disabled}
          onClick={() => s.step(1)}
        />
      )}
      <PopoverPrimitive.Root
        open={s.listOpen}
        onOpenChange={(open, details) => {
          // A press on the field or its buttons is the field's; Escape leaves it as it was, the keys back in the document.
          if (open) return;
          const target = details.event?.target;
          if (target instanceof Node && box.current?.contains(target)) return;
          if (details.reason === "escape-key") s.cancel();
          else s.setListOpen(false);
        }}
      >
        <EditorPopoverContent anchor={field} initialFocus={false} finalFocus={false} className="min-w-16 p-1">
          <div role="menu" aria-label="Font sizes">
            {s.options.map((o) => (
              <button
                key={o.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-active={o.active ? "" : undefined}
                className="flex w-full justify-center rounded-md px-2 py-1 hover:bg-accent data-active:font-semibold"
                onMouseDown={keepFocus}
                onClick={() => s.apply(o.size)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </EditorPopoverContent>
      </PopoverPrimitive.Root>
    </span>
  );
}
