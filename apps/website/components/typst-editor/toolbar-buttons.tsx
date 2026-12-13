"use client";

// The toolbars' buttons, each a component that reads the editor from context and renders again only
// when what it shows changes: put them in a `<ToolbarGroup>` of the fixed or floating toolbar, in any
// order, with your own labels and icons.
//
//   <MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" />   a mark's toggle
//   <CommandButton command={insertBlock("…")} label="Name line" icon="pen-line" />   any edit
//   <ItemButton item="align" />   a plugin's toolbar item by its key: a toggle, menu, picker or field
//   <UndoButton /> <RedoButton /> <SearchButton /> <PrintButton /> <PaintFormatButton />
//   <SwitchButtons />   the plugins' switches (edu's Show answers)
//   <PluginToolbarItems />   the toolbar items of plugins other than the editor's own, in their groups

import {
  type EditorCommand,
  type EditorState,
  type EditorView,
  laidOutText,
  REPLACE_KEY,
  type ToolbarItem,
  type ToolbarItemState,
  useCommandButton,
  useEditorRef,
  useHistoryButton,
  useMarkToolbarButton,
  usePluginToolbarItems,
  usePromptField,
  useToolbarItem,
} from "@typstream/editor-react";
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
import { ToolbarGroup } from "@/components/typst-editor/toolbar";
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

/** A button's look: what it says, its icon (`EditorIcon`'s name) and its keys for the tooltip. */
interface Look {
  label: string;
  icon?: string;
  shortcut?: string | readonly string[];
  className?: string;
}

/** A mark's toggle: pressed where the selection has the mark, a press puts it on or takes it off. */
export function MarkButton({ mark, ...look }: Look & { mark: string }) {
  const b = useMarkToolbarButton(mark);
  return <HintButton {...look} pressed={b.pressed} disabled={b.disabled} onClick={b.onClick} />;
}

/** A button for any edit (`insertBlock(…)`, a command of yours): pressed while `active` says so. */
export function CommandButton({
  command,
  active,
  ...look
}: Look & { command: EditorCommand; active?: (state: EditorState, view: EditorView) => boolean }) {
  const b = useCommandButton(command, active);
  return <HintButton {...look} pressed={b.pressed} disabled={b.disabled} onClick={b.onClick} />;
}

export function UndoButton(look: Partial<Look>) {
  const b = useHistoryButton("undo");
  return <HintButton label="Undo" icon="undo" shortcut="Mod-z" {...look} disabled={b.disabled} onClick={b.onClick} />;
}

export function RedoButton(look: Partial<Look>) {
  const b = useHistoryButton("redo");
  return (
    <HintButton label="Redo" icon="redo" shortcut="Mod-Shift-z" {...look} disabled={b.disabled} onClick={b.onClick} />
  );
}

/** Opens find and replace (Ctrl+F, Ctrl+H). */
export function SearchButton(look: Partial<Look>) {
  const editor = useEditorRef();
  return (
    <HintButton
      label="Search the document"
      icon="search"
      shortcut={["Mod-f", REPLACE_KEY]}
      {...look}
      onClick={() => editor.openFind(false)}
    />
  );
}

/** Prints the document's PDF (Ctrl+P). */
export function PrintButton(look: Partial<Look>) {
  const editor = useEditorRef();
  return (
    <HintButton
      label="Print"
      icon="printer"
      shortcut="Mod-p"
      {...look}
      disabled={editor.printing}
      onClick={editor.print}
    />
  );
}

/**
 * The paint format brush: a click picks up the selection's format for one use, a double click keeps
 * it for many (the second click of a double click puts it down, the double click picks it up to keep).
 */
export function PaintFormatButton(look: Partial<Look>) {
  const editor = useEditorRef();
  return (
    <HintButton
      label="Paint format"
      icon="paint-roller"
      shortcut={["Mod-Alt-c", "Mod-Alt-v"]}
      {...look}
      pressed={!!editor.paint}
      onClick={() => editor.togglePaint(false)}
      onDoubleClick={() => {
        if (!editor.paint) editor.togglePaint(true);
      }}
    />
  );
}

/** The plugins' switches (edu's "Show answers"): each sets an input of the document while it is on. */
export function SwitchButtons() {
  const editor = useEditorRef();
  return (
    <>
      {editor.switches.map((s) => (
        // An icon where it has one, its name in the tooltip: a toolbar has little room.
        <HintButton key={s.input} label={s.label} icon={s.icon} pressed={s.active} onClick={s.toggle}>
          {s.icon ? undefined : s.label}
        </HintButton>
      ))}
    </>
  );
}

/** A menu of entries, the active one checked: a plugin's `items` (alignment, the text style) or a select picker. */
function ItemMenu({
  label,
  icon,
  text,
  entries,
  disabled,
  shortcut,
  className,
}: Look & {
  /** The value shown in the button (the text style), where it has no icon. */
  text?: string;
  entries: readonly {
    key: string;
    label: string;
    icon?: string;
    shortcut?: string;
    active: boolean;
    disabled?: boolean;
    labelStyle?: { size?: number; bold?: boolean };
    select(): void;
  }[];
  disabled?: boolean;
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

/** A button opening a text field (a link's address, Ctrl+K): Enter applies it, Remove takes it off. */
function PromptButton({ item, look, disabled }: { item: ToolbarItem; look: Look; disabled: boolean }) {
  const f = usePromptField(item);
  const prompt = item.prompt as NonNullable<ToolbarItem["prompt"]>;
  const id = `typst-editor-prompt-${item.key}`;
  return (
    <Popover open={f.open} onOpenChange={(open) => (open ? !f.open && f.toggle() : f.close())}>
      <Hint label={look.label} shortcut={look.shortcut}>
        <PopoverTrigger
          // A component selected whole: a link would only take part of its text.
          disabled={disabled}
          render={
            <ToolButton
              ref={f.buttonRef}
              {...look}
              aria-haspopup="dialog"
              data-active={f.current !== null ? "" : undefined}
            />
          }
        />
      </Hint>
      <EditorPopoverContent finalFocus={false} aria-label={look.label} className="w-72">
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

/** An item as its kind draws it. */
function ItemControl({ state, look }: { state: ToolbarItemState; look: Look }) {
  const editor = useEditorRef();
  const view = editor.view as EditorView;
  const { item, disabled, value } = state;
  if (!item) return null;
  if (item.prompt) return <PromptButton item={item} look={look} disabled={disabled} />;
  if (item.picker) {
    const apply = item.picker.apply;
    const pick = (v: string | null) => state.run(apply(v));
    if (item.picker.kind === "color")
      return (
        <ColorPicker
          label={look.label}
          icon={look.icon}
          value={value}
          options={item.picker.options}
          onSelect={pick}
          disabled={disabled}
        />
      );
    if (item.picker.kind === "font")
      return (
        <FontPicker
          label={look.label}
          value={value}
          shown={value ?? laidOutText(view)?.font ?? null}
          options={item.picker.options}
          onSelect={pick}
          disabled={disabled}
        />
      );
    if (item.picker.kind === "size") return <FontSize item={item} disabled={disabled} />;
    return (
      <ItemMenu
        {...look}
        disabled={disabled}
        text={item.picker.options.find((o) => o.value === value)?.label ?? "Default"}
        className={cn("w-28", look.className)}
        entries={item.picker.options.map((o) => ({
          key: o.label,
          label: o.label,
          active: o.value === value,
          select: () => pick(o.value),
        }))}
      />
    );
  }
  if (item.items) {
    const shown = state.entries.find((e) => e.active);
    return (
      <ItemMenu
        {...look}
        icon={look.icon && shown?.item.icon ? shown.item.icon : look.icon}
        // A word processor's box with the value in it (the text style), where it has no icon.
        text={look.icon ? undefined : (state.current ?? look.label)}
        className={cn(look.icon ? undefined : "w-28", look.className)}
        // An icon alone says little: its tooltip has the keys of what it opens.
        shortcut={look.shortcut ?? (look.icon ? item.items.flatMap((i) => i.shortcut ?? []) : undefined)}
        disabled={disabled}
        entries={state.entries.map((e) => ({
          key: e.item.key,
          label: e.item.label,
          ...(e.item.icon ? { icon: e.item.icon } : {}),
          ...(e.item.labelStyle ? { labelStyle: e.item.labelStyle } : {}),
          ...(e.item.shortcut ? { shortcut: e.item.shortcut } : {}),
          active: e.active,
          disabled: e.disabled,
          select: e.select,
        }))}
      />
    );
  }
  return <HintButton {...look} pressed={state.pressed} disabled={disabled} onClick={() => state.run()} />;
}

/**
 * A plugin's toolbar item by its key (`styles`, `font`, `size`, `color`, `highlight`, `link`, `align`,
 * `list`, `enum`, `outdent`, `indent`, `clear-formatting`, … or a plugin's own), drawn as its kind
 * is: a toggle, a button, a menu, a picker or a field. Its label, icon and keys are the plugin's
 * unless you give your own. Nothing where no plugin has the item.
 */
export function ItemButton({ item, ...look }: Partial<Look> & { item: string | ToolbarItem }) {
  const state = useToolbarItem(item);
  if (!state.item) return null;
  return (
    <ItemControl
      state={state}
      look={{
        label: look.label ?? state.item.label,
        icon: look.icon ?? state.item.icon,
        shortcut: look.shortcut ?? state.item.shortcut,
        className: look.className,
      }}
    />
  );
}

/**
 * The toolbar (or floating) items of the plugins other than the editor's own, each group of them a
 * `<ToolbarGroup>` by its name: a plugin's buttons, where you put this.
 */
export function PluginToolbarItems({ where = "toolbar" }: { where?: "toolbar" | "floating" }) {
  const groups = usePluginToolbarItems(where);
  return (
    <>
      {groups.map((group) => {
        const name = group[0]?.group ?? group[0]?.key ?? "plugin";
        return (
          <ToolbarGroup key={name} name={name}>
            {group.map((item) => (
              <ItemButton key={item.key} item={item} />
            ))}
          </ToolbarGroup>
        );
      })}
    </>
  );
}
