"use client";

// A colour picker (the text colour, the highlight): swatches in a grid, and a reset that takes the
// colour off. The arrows move through the grid, a letter to the next colour of that name, Enter picks.

import { cn } from "cn";
import { type KeyboardEvent, useRef } from "react";
import { Caret, EditorPopoverContent, Hint, ToolButton, usePopup } from "@/components/typst-editor/editor-ui";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

export interface ColorOption {
  value: string | null;
  label: string;
  /** What the swatch shows, where it isn't `value` (a CSS colour). */
  swatch?: string;
}

/** Ten swatches a row for a full palette, else five. */
const columnsFor = (count: number) => (count > 20 ? 10 : 5);

export function ColorPicker({
  label,
  icon,
  value,
  options,
  onSelect,
  disabled,
}: {
  label: string;
  icon?: string;
  /** The colour at the selection, `null` for none. */
  value: string | null;
  options: readonly ColorOption[];
  onSelect: (value: string | null) => void;
  disabled?: boolean;
}) {
  const { open, setOpen, finalFocus } = usePopup();
  const grid = useRef<HTMLDivElement>(null);
  const none = options.find((o) => o.value === null);
  const colours = options.filter((o) => o.value !== null);
  const columns = columnsFor(colours.length);
  const lead = none ? 1 : 0;
  const pick = (v: string | null) => {
    setOpen(false);
    onSelect(v);
  };
  // The arrows through the grid (the reset is a row of its own), Home and End to its ends.
  const onKeyDown = (e: KeyboardEvent) => {
    const all = [...(grid.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = all.indexOf(e.target as HTMLButtonElement);
    const n = all.length;
    let to: number | undefined;
    if (e.key === "ArrowRight") to = (at + 1) % n;
    else if (e.key === "ArrowLeft") to = (at + n - 1) % n;
    else if (e.key === "ArrowDown") to = at < lead ? lead : Math.min(at + columns, n - 1);
    else if (e.key === "ArrowUp") to = at < lead + columns ? Math.min(at, lead - 1) : at - columns;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = n - 1;
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      // A letter: the next swatch whose name starts with it (Red, then Rose), round at the end.
      const letter = e.key.toLowerCase();
      for (let i = 1; i <= n && to === undefined; i++) {
        const b = all[(at + i) % n] as HTMLButtonElement;
        if (b.getAttribute("aria-label")?.toLowerCase().startsWith(letter)) to = (at + i) % n;
      }
      if (to === undefined) return;
    } else if (e.key === "Tab") {
      // Closed, the keys back where they were: not on to the next control.
      e.preventDefault();
      return setOpen(false);
    } else return;
    all[to ?? -1]?.focus();
    e.preventDefault();
  };
  const activeOf = (v: string | null) => (v === null ? value === null : v.toLowerCase() === value?.toLowerCase());
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label={label}>
        <PopoverTrigger
          disabled={disabled}
          render={
            <ToolButton label={label} name={label} aria-haspopup="listbox" className="w-9 gap-0.5 px-1">
              <span className="inline-flex flex-col items-center">
                <EditorIcon name={icon} className="size-4!" />
                <span
                  className="-mt-px h-[3px] w-[18px] rounded-[1px]"
                  style={{ background: value ?? "currentColor", opacity: value ? undefined : 0.85 }}
                />
              </span>
              <Caret />
            </ToolButton>
          }
        />
      </Hint>
      <EditorPopoverContent
        finalFocus={finalFocus}
        aria-label={label}
        initialFocus={() =>
          grid.current?.querySelector<HTMLElement>("[data-active]") ?? grid.current?.querySelector("button") ?? true
        }
        className="w-auto"
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys of the swatches inside */}
        <div ref={grid} onKeyDown={onKeyDown}>
          {none && (
            <button
              type="button"
              className="mb-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
              aria-label={`${none.label} (${label})`}
              data-active={value === null ? "" : undefined}
              onClick={() => pick(null)}
            >
              <span className="relative inline-block size-5 rounded-full border bg-background after:absolute after:inset-x-[-2px] after:top-[45%] after:h-[1.5px] after:-rotate-45 after:bg-red-600" />
              {none.label}
            </button>
          )}
          <div
            role="listbox"
            aria-label={label}
            className="grid gap-1 px-1.5 pb-1.5"
            style={{ gridTemplateColumns: `repeat(${columns}, 20px)` }}
          >
            {colours.map((o) => (
              <button
                key={o.label}
                type="button"
                role="option"
                aria-selected={activeOf(o.value)}
                aria-label={o.label}
                title={o.label}
                data-active={activeOf(o.value) ? "" : undefined}
                className={cn(
                  "size-5 rounded-full border border-black/10 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                  "data-active:ring-2 data-active:ring-primary data-active:ring-offset-1",
                )}
                style={{ background: o.swatch ?? o.value ?? undefined }}
                onClick={() => pick(o.value)}
              />
            ))}
          </div>
        </div>
      </EditorPopoverContent>
    </Popover>
  );
}
