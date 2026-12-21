"use client";

// The toolbars' buttons, each a component that reads the editor from context and renders again only
// when what it shows changes: put them in a `<ToolbarGroup>` of the fixed or floating toolbar, in any
// order, with your own labels and icons.
//
//   <MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" />   a mark's toggle
//   <CommandButton command={insertBlock("…")} label="Name line" icon="pen-line" />   any edit
//   <ItemButton item="align" />   a plugin's toolbar item by its key: a toggle, menu, picker or field
//   <UndoButton /> <RedoButton /> <SearchButton /> <ReplaceButton /> <PrintButton /> <PaintFormatButton />
//   <PasteButton /> <CutButton /> <CopyButton />   the clipboard, as Word's Paste, Cut and Copy
//   <GrowFontButton /> <ShrinkFontButton />   the size one point up or down
//   <StyleGallery />   the paragraph styles as tiles, as Word's gallery shows them
//   <SwitchButtons />   the plugins' switches (edu's Show answers)
//
// `large` on a button or an item's menu draws it as a ribbon's large button: its icon over its label.
//   <PluginToolbarItems />   the toolbar items of plugins other than the editor's own, in their groups

import {
  type EditorCommand,
  type EditorState,
  type EditorView,
  REPLACE_KEY,
  type ToolbarItem,
  type ToolbarItemState,
  ToolbarScope,
  useClipboardButton,
  useCommandButton,
  useEditorRef,
  useFontStepButton,
  useHistoryButton,
  useMarkToolbarButton,
  usePluginToolbarItems,
  usePromptField,
  useToolbarItem,
} from "@typstream/editor-react";
import { cn } from "cn";
import { useContext, useRef } from "react";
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
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

/** A button's look: what it says, its icon (`EditorIcon`'s name) and its keys for the tooltip. */
interface Look {
  label: string;
  icon?: string;
  shortcut?: string | readonly string[];
  className?: string;
  /** A ribbon's large button: the icon over the label. */
  large?: boolean;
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

/** Opens find and replace with the replace field (Ctrl+H; ⌘⇧H on Apple platforms). */
export function ReplaceButton(look: Partial<Look>) {
  const editor = useEditorRef();
  return (
    <HintButton label="Replace" icon="replace" shortcut={REPLACE_KEY} {...look} onClick={() => editor.openFind(true)} />
  );
}

/** Cuts the selection to the clipboard (Ctrl+X): disabled with nothing selected. */
export function CutButton(look: Partial<Look>) {
  const b = useClipboardButton("cut");
  return (
    <HintButton label="Cut" icon="scissors" shortcut="Mod-x" {...look} disabled={b.disabled} onClick={b.onClick} />
  );
}

/** Copies the selection to the clipboard (Ctrl+C): disabled with nothing selected. */
export function CopyButton(look: Partial<Look>) {
  const b = useClipboardButton("copy");
  return <HintButton label="Copy" icon="copy" shortcut="Mod-c" {...look} disabled={b.disabled} onClick={b.onClick} />;
}

/**
 * Word's Paste: a large button that pastes what the clipboard has (with its formatting, when it was
 * copied here), and under it a menu to paste the text only. Where the browser won't let the page read
 * the clipboard, it says to press Ctrl+V.
 */
export function PasteButton() {
  const paste = useClipboardButton("paste");
  const text = useClipboardButton("paste-text");
  const { open, setOpen, close, actionsRef, finalFocus } = usePopup();
  const box = useRef<HTMLDivElement>(null);
  const refused = paste.refused || text.refused;
  const dismiss = () => {
    paste.dismiss();
    text.dismiss();
  };
  return (
    <div ref={box} className="flex flex-col items-stretch">
      <Hint label="Paste" shortcut="Mod-v">
        <ToolButton label="Paste" icon="clipboard-paste" className="h-9 w-12 [&_svg]:size-6!" onClick={paste.onClick} />
      </Hint>
      <DropdownMenu modal={false} open={open} onOpenChange={setOpen} actionsRef={actionsRef}>
        <Hint label="Paste options">
          <DropdownMenuTrigger
            render={
              <ToolButton label="Paste options" name="Paste options" className="h-5 w-12 gap-0.5 px-1 text-xs">
                Paste
                <Caret />
              </ToolButton>
            }
          />
        </Hint>
        <EditorMenuContent finalFocus={finalFocus} onClose={close} aria-label="Paste options" className="min-w-52">
          <DropdownMenuItem onClick={paste.onClick} className="[&_svg]:size-4">
            <EditorIcon name="clipboard-paste" />
            Keep formatting
            <DropdownMenuShortcut className="pl-6">{keysOf("Mod-v")[0]}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={text.onClick} className="[&_svg]:size-4">
            <EditorIcon name="type" />
            Keep text only
            <DropdownMenuShortcut className="pl-6">{keysOf("Mod-Shift-v")[0]}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </EditorMenuContent>
      </DropdownMenu>
      <Popover open={refused} onOpenChange={(o) => !o && dismiss()}>
        <EditorPopoverContent
          anchor={box}
          finalFocus={false}
          role="alertdialog"
          aria-label="Paste"
          className="flex w-64 flex-col gap-2 text-sm"
        >
          <p>
            Your browser doesn't let the toolbar read the clipboard. Press <Kbd>{keysOf("Mod-v")[0]}</Kbd> to paste.
          </p>
          <Button size="sm" variant="outline" className="self-end" onClick={dismiss}>
            OK
          </Button>
        </EditorPopoverContent>
      </Popover>
    </div>
  );
}

/** Word's Grow Font: the selection's size one point up (Ctrl+Shift+.). */
export function GrowFontButton(look: Partial<Look>) {
  const b = useFontStepButton(1);
  return (
    <HintButton
      label="Increase font size"
      icon="a-arrow-up"
      shortcut="Mod-Shift-."
      {...look}
      disabled={b.disabled}
      onClick={b.onClick}
    />
  );
}

/** Word's Shrink Font: the selection's size one point down (Ctrl+Shift+,). */
export function ShrinkFontButton(look: Partial<Look>) {
  const b = useFontStepButton(-1);
  return (
    <HintButton
      label="Decrease font size"
      icon="a-arrow-down"
      shortcut="Mod-Shift-,"
      {...look}
      disabled={b.disabled}
      onClick={b.onClick}
    />
  );
}

/**
 * The paragraph styles as tiles, as Word's style gallery shows them: each in its own look, the
 * paragraph's pressed; `count` of them (default 4), all of them in the menu at its end (Styles).
 */
export function StyleGallery({ count = 4 }: { count?: number }) {
  const state = useToolbarItem("styles");
  // In the ⋮ menu, as wide as a narrow editor may be: two tiles, the rest in the menu.
  const overflow = useContext(ToolbarScope)?.location === "overflow";
  if (!state.item) return null;
  return (
    // One framed box, as Word's: the tiles flat in it, the menu's button at its edge.
    <div className="flex h-[58px] items-stretch self-center overflow-hidden rounded-sm border border-border bg-background">
      {state.entries.slice(0, overflow ? Math.min(count, 2) : count).map((e) => (
        <Hint key={e.item.key} label={e.item.label} shortcut={e.item.shortcut}>
          <ToolButton
            label={e.item.label}
            name={e.item.label}
            pressed={e.active}
            disabled={e.disabled}
            onClick={e.select}
            className="h-full w-[70px] flex-col justify-center gap-1 rounded-none px-1 aria-pressed:ring-1 aria-pressed:ring-primary/60 aria-pressed:ring-inset"
          >
            <span
              aria-hidden="true"
              className="leading-none"
              style={{
                fontSize: `${Math.min(e.item.labelStyle?.size ?? 1, 1.5) * 0.95}rem`,
                fontWeight: e.item.labelStyle?.bold ? 600 : 400,
              }}
            >
              AaBb
            </span>
            <span className="max-w-full truncate text-[10px] leading-none text-muted-foreground">{e.item.label}</span>
          </ToolButton>
        </Hint>
      ))}
      <ItemControl
        state={state}
        look={{
          label: "Styles",
          icon: "chevron-down",
          className: "h-full w-5 rounded-none border-l border-border px-0",
        }}
      />
    </div>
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
  large,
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
            large ? (
              <ToolButton large label={label} icon={icon} shortcut={shortcut} name={label} className={className}>
                {label}
                <Caret />
              </ToolButton>
            ) : (
              <ToolButton
                label={label}
                icon={icon}
                shortcut={shortcut}
                name={label}
                aria-description={text}
                className={cn(text ? "justify-start gap-1.5 px-2" : "gap-0.5 px-1", className)}
              >
                {text && <span className="min-w-0 flex-1 truncate text-left">{text}</span>}
                {/* A chevron is a caret already (the style gallery's More). */}
                {icon !== "chevron-down" && <Caret />}
              </ToolButton>
            )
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
              {e.shortcut && <DropdownMenuShortcut className="pl-6">{keysOf(e.shortcut)[0]}</DropdownMenuShortcut>}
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
          shown={state.shown}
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
        text={look.icon || look.large ? undefined : (state.current ?? look.label)}
        className={cn(look.icon || look.large ? undefined : "w-28", look.className)}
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
        large: look.large,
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
