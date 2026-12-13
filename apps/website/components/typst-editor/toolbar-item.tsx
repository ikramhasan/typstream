"use client";

// One of the plugins' toolbar items, as the fixed and floating toolbars show it at the selection: a
// toggle (bold), a button (indent), a menu (the text style, alignment, lists), a picker (colours, the
// font, its size), or a field (a link's address, Ctrl+K).

import { canRun, type EditorView, laidOutText, type ToolbarItem, usePromptField } from "@typstream/editor-react";
import { cn } from "cn";
import { ColorPicker } from "@/components/typst-editor/color-picker";
import {
  Caret,
  EditorMenuContent,
  EditorPopoverContent,
  Hint,
  HintButton,
  keysOf,
  ToolButton,
  usePopup,
} from "@/components/typst-editor/editor-ui";
import { FontPicker } from "@/components/typst-editor/font-picker";
import { FontSize } from "@/components/typst-editor/font-size";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

/** An entry of an {@link ItemMenu}. */
interface MenuEntry {
  key: string;
  label: string;
  icon?: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  /** Its label at a size (em) and weight of its own: a text style shown in its style. */
  labelStyle?: { size?: number; bold?: boolean };
  select(): void;
}

/** A button opening a menu of entries, the active one checked. */
function ItemMenu({
  label,
  icon,
  text,
  entries,
  disabled,
  shortcut,
  className,
}: {
  label: string;
  icon?: string;
  /** The value shown in the button (the text style), where it has no icon. */
  text?: string;
  entries: readonly MenuEntry[];
  disabled?: boolean;
  shortcut?: string | readonly string[];
  className?: string;
}) {
  const { open, setOpen, close, actionsRef, finalFocus } = usePopup();
  const active = entries.find((e) => e.active)?.key ?? "";
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen} actionsRef={actionsRef}>
      <Hint label={label} shortcut={shortcut}>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <ToolButton
              label={label}
              icon={icon}
              shortcut={shortcut}
              name={label}
              aria-description={text}
              className={cn(text ? "justify-start gap-1.5 px-2" : "gap-0.5 px-1", className)}
            >
              {text && <span className="min-w-0 flex-1 truncate text-left">{text}</span>}
              <Caret />
            </ToolButton>
          }
        />
      </Hint>
      <EditorMenuContent finalFocus={finalFocus} onClose={close} aria-label={label} className="min-w-44">
        <DropdownMenuRadioGroup value={active}>
          {entries.map((e) => (
            <DropdownMenuRadioItem
              key={e.key}
              value={e.key}
              closeOnClick
              disabled={e.disabled}
              onClick={e.select}
              className="[&_svg]:size-4"
            >
              {e.icon && <EditorIcon name={e.icon} />}
              <span
                style={
                  e.labelStyle
                    ? { fontSize: `${e.labelStyle.size ?? 1}em`, fontWeight: e.labelStyle.bold ? 600 : undefined }
                    : undefined
                }
              >
                {e.label}
              </span>
              {e.shortcut && <DropdownMenuShortcut>{keysOf(e.shortcut)[0]}</DropdownMenuShortcut>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </EditorMenuContent>
    </DropdownMenu>
  );
}

/** A button opening a text field (a link's address): Enter applies it, Remove takes it off. */
function LinkField({ item, view }: { item: ToolbarItem; view: EditorView }) {
  const f = usePromptField(view, item);
  const prompt = item.prompt as NonNullable<ToolbarItem["prompt"]>;
  const id = `typst-editor-prompt-${item.key}`;
  return (
    <Popover open={f.open} onOpenChange={(open) => (open ? !f.open && f.toggle() : f.close())}>
      <Hint label={item.label} shortcut={item.shortcut}>
        <PopoverTrigger
          // A component selected whole: a link would only take part of its text.
          disabled={!!view.state.selection.node}
          render={
            <ToolButton
              ref={f.buttonRef}
              label={item.label}
              icon={item.icon}
              shortcut={item.shortcut}
              aria-haspopup="dialog"
              data-active={f.current !== null ? "" : undefined}
            />
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={false} aria-label={item.label} className="w-72">
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            f.submit();
          }}
        >
          <Label htmlFor={id}>{prompt.label}</Label>
          <Input
            id={id}
            value={f.draft}
            placeholder={prompt.placeholder}
            autoFocus
            aria-invalid={f.refused || undefined}
            onChange={(e) => f.setDraft(e.target.value)}
          />
          {f.refused && (
            <small className="text-destructive" role="alert">
              This address can't be used. Try one that starts with https://
            </small>
          )}
          <span className="flex gap-1">
            <Button type="submit" size="sm">
              Apply
            </Button>
            {f.current !== null && (
              <Button type="button" size="sm" variant="destructive" onClick={f.remove}>
                Remove
              </Button>
            )}
          </span>
        </form>
      </EditorPopoverContent>
    </Popover>
  );
}

/** A plugin's toolbar item at the view's state. */
export function ToolbarItemControl({ item, view }: { item: ToolbarItem; view: EditorView }) {
  const { state, schema } = view;
  const run = (command: NonNullable<ToolbarItem["run"]>) => {
    view.run(command);
    view.focus();
  };
  if (item.prompt) return <LinkField item={item} view={view} />;
  if (item.picker) {
    const value = item.picker.value(state, schema);
    const apply = item.picker.apply;
    // Text styling has nothing to style in a component selected whole (its marks are its own).
    const off = !!state.selection.node;
    if (item.picker.kind === "color")
      return (
        <ColorPicker
          label={item.label}
          icon={item.icon}
          value={value}
          options={item.picker.options}
          onSelect={(v) => run(apply(v))}
          disabled={off}
        />
      );
    if (item.picker.kind === "font")
      return (
        <FontPicker
          view={view}
          label={item.label}
          value={value}
          shown={value ?? laidOutText(view)?.font ?? null}
          options={item.picker.options}
          onSelect={(v) => run(apply(v))}
          disabled={off}
        />
      );
    if (item.picker.kind === "size") return <FontSize item={item} view={view} disabled={off} />;
    return (
      <ItemMenu
        label={item.label}
        disabled={off}
        text={item.picker.options.find((o) => o.value === value)?.label ?? "Default"}
        className="w-28"
        entries={item.picker.options.map((o) => ({
          key: o.label,
          label: o.label,
          active: o.value === value,
          select: () => run(apply(o.value)),
        }))}
      />
    );
  }
  if (item.items) {
    const current = item.current?.(state, schema) ?? null;
    const shown = item.items.find((i) => i.active?.(state, schema));
    return (
      <ItemMenu
        label={item.label}
        icon={item.icon && shown?.icon ? shown.icon : item.icon}
        // A word processor's box with the value in it (the text style), where it has no icon.
        text={item.icon ? undefined : (current ?? item.label)}
        className={item.icon ? undefined : "w-28"}
        // An icon alone says little: its tooltip has the keys of what it opens.
        shortcut={item.shortcut ?? (item.icon ? item.items.flatMap((i) => i.shortcut ?? []) : undefined)}
        disabled={!item.items.some((i) => canRun(view, i))}
        entries={item.items.map((i) => ({
          key: i.key,
          label: i.label,
          ...(i.icon ? { icon: i.icon } : {}),
          ...(i.labelStyle ? { labelStyle: i.labelStyle } : {}),
          ...(i.shortcut ? { shortcut: i.shortcut } : {}),
          active: !!i.active?.(state, schema),
          // What the block already is stays readable; what can't be done here is greyed.
          disabled: !i.active?.(state, schema) && !canRun(view, i),
          select: () => i.run && run(i.run),
        }))}
      />
    );
  }
  const active = item.active?.(state, schema);
  return (
    <HintButton
      label={item.label}
      icon={item.icon}
      shortcut={item.shortcut}
      pressed={active ?? undefined}
      disabled={!canRun(view, item)}
      onClick={() => item.run && run(item.run)}
    />
  );
}
