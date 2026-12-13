"use client";

// The font picker: the family at the selection, and a search over the families the plugins bring
// (Typst's own, a catalogue's short list, then every family of its index as you type).

import { type EditorView, useFontSearch } from "@typstream/editor-react";
import {
  Caret,
  EditorPopoverContent,
  Hint,
  SEARCH_FIELD,
  SearchList,
  ToolButton,
  usePopup,
} from "@/components/typst-editor/editor-ui";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

interface FontPickerProps {
  view: EditorView;
  label: string;
  /** The family the source names at the selection, if any. */
  value: string | null;
  /** The family the button shows: the pages' where the source names none. */
  shown?: string | null;
  /** The picker's own options (Default). */
  options: readonly { value: string | null; label: string }[];
  onSelect: (family: string | null) => void;
  disabled?: boolean;
}

function FontList({ view, value, options, onSelect, onClose }: FontPickerProps & { onClose: () => void }) {
  const s = useFontSearch(view, { value, options, onSelect, onClose });
  return (
    <>
      <input
        className={SEARCH_FIELD}
        placeholder="Search fonts…"
        aria-label="Search fonts"
        // biome-ignore lint/a11y/noAutofocus: the picker opened to type into it
        autoFocus
        value={s.query}
        onChange={(e) => s.setQuery(e.target.value)}
        onKeyDown={s.onKeyDown}
      />
      <SearchList listRef={s.listRef} entries={s.entries} highlighted={s.highlighted} onHighlight={s.setHighlighted} />
    </>
  );
}

export function FontPicker(props: FontPickerProps) {
  const { label, shown = props.value, disabled, onSelect } = props;
  const { open, setOpen, finalFocus } = usePopup();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label={label}>
        <PopoverTrigger
          disabled={disabled}
          render={
            <ToolButton
              label={label}
              name={label}
              aria-description={shown ?? "Default"}
              aria-haspopup="dialog"
              className="w-[118px] justify-start gap-1.5 px-2"
            >
              <span className="min-w-0 flex-1 truncate text-left">{shown ?? label}</span>
              <Caret />
            </ToolButton>
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={finalFocus} aria-label={label} className="flex max-h-96 w-60 flex-col">
        <FontList
          {...props}
          onSelect={(family) => {
            setOpen(false);
            onSelect(family);
          }}
          onClose={() => setOpen(false)}
        />
      </EditorPopoverContent>
    </Popover>
  );
}
