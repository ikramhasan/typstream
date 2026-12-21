"use client";

// The editor's building blocks, on shadcn/ui: toolbar buttons that leave the caret in the document,
// with a tooltip that says what they do and their keys; menus and popovers kept inside the editor's
// pane that give the keys back to where they were when they close; a list moved through with the
// arrows (the insert menu's, the font picker's); a layer on the page for what floats over the pages.
// Everything here is yours to restyle.

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import {
  APPLE,
  chromeProps,
  keepFocus,
  paneOf,
  shortcutLabel,
  useEditorView,
  useHoldFloating,
} from "@typstream/editor-react";
import { cn } from "cn";
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * The editor's pane (`paneOf`: what shows its pages, under the fixed toolbar) as a collision boundary
 * for Base UI's positioners: menus and popovers stay inside it, however narrow the editor is.
 */
export function usePaneBoundary() {
  const view = useEditorView();
  const box = view ? paneOf(view) : null;
  return box
    ? { x: box.left, y: box.top, width: Math.max(box.right - box.left, 0), height: Math.max(box.bottom - box.top, 0) }
    : ("clipping-ancestors" as const);
}

/** Keys as the platform writes them: `Ctrl+B`, `⌘B`. */
export const keysOf = (shortcut?: string | readonly string[]) =>
  [shortcut ?? []].flat().flatMap((s) => shortcutLabel(s) ?? []);

/** Keys as `aria-keyshortcuts` writes them: `Control+B`, `Meta+B` on Apple platforms. */
export const ariaKeysOf = (shortcut?: string | readonly string[]): string | undefined => {
  const all = [shortcut ?? []].flat().map((s) => {
    const parts = s.split("-");
    const key = (parts.pop() ?? "").toUpperCase();
    const mods: Record<string, string> = {
      mod: APPLE ? "Meta" : "Control",
      ctrl: "Control",
      shift: "Shift",
      alt: "Alt",
    };
    return [...parts.map((p) => mods[p.toLowerCase()] ?? p), key].join("+");
  });
  return all.length ? all.join(" ") : undefined;
};

/** A tooltip with what a control does and its keys. `children` is the control (or a trigger rendering it). */
export function Hint({
  label,
  shortcut,
  children,
}: {
  label: string;
  shortcut?: string | readonly string[];
  children: ReactElement;
}) {
  const keys = keysOf(shortcut);
  return (
    <Tooltip
      // Escape closes the tooltip and goes on to what it is for: a toolbar's (back to the document), a
      // popover's around it (closed).
      onOpenChange={(open, details) => {
        if (!open && details.reason === "escape-key") details.allowPropagation();
      }}
    >
      <TooltipTrigger render={children} />
      <TooltipContent {...chromeProps} className="print:hidden">
        {label}
        {keys.map((k) => (
          <Kbd key={k}>{k}</Kbd>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

export interface ToolButtonProps extends Omit<ComponentProps<"button">, "children" | "value" | "defaultValue"> {
  /** What it does: its accessible name and its tooltip. */
  label: string;
  /** An icon's name (`EditorIcon`'s). */
  icon?: string;
  /** Its keys, or the keys of what it opens, for the tooltip. */
  shortcut?: string | readonly string[];
  /** A toggle's state (`aria-pressed`); leave it out for a plain button. */
  pressed?: boolean;
  /** Text after the icon; with it, the label is the tooltip only (`name` names it). */
  children?: ReactNode;
  /** Its accessible name where its text isn't one (a dropdown showing its value). */
  name?: string;
  variant?: "ghost" | "destructive" | "outline";
  /**
   * A ribbon's large button, as Word's Paste or Table: its icon over its label (`children`, else
   * `label`), two rows of the toolbar tall.
   */
  large?: boolean;
}

/** A large button's look: the icon over the label, as tall as two rows of small buttons. */
const LARGE =
  "h-auto min-h-[58px] min-w-12 flex-col justify-center gap-1 px-1.5 py-1 text-xs leading-none [&_svg:not([class*='size-'])]:size-6";

/**
 * A toolbar's button: a press leaves the caret in the document, a tooltip says what it does. A
 * `pressed` toggle is shadcn's Toggle; anything else its Button. Only its colours change with a
 * transition: bars are shown by their visibility, which `transition-all` would keep hidden on the
 * buttons for a moment.
 */
export function ToolButton({
  label,
  icon,
  shortcut,
  pressed,
  children,
  name,
  className,
  variant = "ghost",
  large,
  onMouseDown,
  ...props
}: ToolButtonProps) {
  const common = {
    "aria-label": name ?? (children || large ? undefined : label),
    "aria-keyshortcuts": ariaKeysOf(shortcut),
    onMouseDown: (e: React.MouseEvent<HTMLButtonElement>) => {
      keepFocus(e);
      onMouseDown?.(e);
    },
  };
  const content = large ? (
    <>
      {icon && <EditorIcon name={icon} />}
      <span className="flex items-center gap-0.5 whitespace-nowrap">{children ?? label}</span>
    </>
  ) : (
    <>
      {icon && <EditorIcon name={icon} />}
      {children}
    </>
  );
  if (pressed !== undefined)
    return (
      <Toggle
        size="sm"
        pressed={pressed}
        className={cn(
          "min-w-7 px-1.5 font-normal transition-colors aria-pressed:bg-primary/12 aria-pressed:text-primary",
          large && LARGE,
          className,
        )}
        {...props}
        {...common}
      >
        {content}
      </Toggle>
    );
  return (
    <Button
      variant={variant}
      size={children || large ? "sm" : "icon-sm"}
      className={cn(
        "font-normal transition-colors aria-expanded:bg-primary/12 aria-expanded:text-primary data-[active]:bg-primary/12 data-[active]:text-primary",
        large && LARGE,
        className,
      )}
      {...props}
      {...common}
    >
      {content}
    </Button>
  );
}

/** A button with its tooltip. */
export function HintButton(props: ToolButtonProps) {
  return (
    <Hint label={props.label} shortcut={props.shortcut}>
      <ToolButton {...props} />
    </Hint>
  );
}

/** A vertical line between a toolbar's groups. */
export function ToolSeparator({ className }: { className?: string }) {
  return <Separator orientation="vertical" className={cn("mx-1 h-5 self-center bg-current/20", className)} />;
}

/** A dropdown's caret: a small filled triangle, as word processors draw it. */
export function Caret() {
  return (
    <svg className="ml-auto size-2.5! opacity-90" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1.5 3.5h7L5 7.5z" fill="currentColor" />
    </svg>
  );
}

/**
 * A popup's focus: where it was when the popup opened, to go back to when it closes (the document
 * after a click, which left it there; the button, from the keyboard), so the selection is as it was.
 */
export function useReturnFocus() {
  const [focus] = useState(() => {
    let before: HTMLElement | null = null;
    return {
      remember: () => {
        const active = document.activeElement;
        before = active instanceof HTMLElement && active !== document.body ? active : null;
      },
      finalFocus: () => {
        const el = before;
        before = null;
        // What the popup did may have put the focus somewhere on purpose (an equation's field, the
        // document after an insert): it stays there.
        const active = document.activeElement;
        if (active && active !== document.body && !active.closest("[data-slot='editor-popup']")) return false;
        return el?.isConnected ? el : true;
      },
    };
  });
  return focus;
}

/**
 * A popup's open state: where the focus goes back to on close, and the floating toolbar kept while
 * it is open (it shows only while the document has the focus).
 */
export function usePopup() {
  const [open, setOpenState] = useState(false);
  const focus = useReturnFocus();
  useHoldFloating(open);
  const setOpen = (next: boolean) => {
    if (next && !open) focus.remember();
    setOpenState(next);
  };
  /** For a Base UI root's `actionsRef`: closing through it keeps the root's own state in step. */
  const actionsRef = useRef<{ close: () => void; unmount: () => void } | null>(null);
  const close = () => (actionsRef.current ? actionsRef.current.close() : setOpen(false));
  return { open, setOpen, close, actionsRef, finalFocus: focus.finalFocus };
}

/**
 * shadcn's popup look, without its animations: a menu is there at once and goes at once, as a word
 * processor's are (Base UI keeps a closing popup until an animation ends, and a key pressed meanwhile
 * would go to it).
 */
const POPUP =
  "z-50 origin-(--transform-origin) rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none print:hidden";

/**
 * A menu's popup (shadcn's DropdownMenuContent, kept inside the editor's pane), the focus back where
 * it was when it closes.
 */
export function EditorMenuContent({
  className,
  finalFocus,
  align = "start",
  children,
  onClose,
  ...props
}: MenuPrimitive.Popup.Props & {
  align?: MenuPrimitive.Positioner.Props["align"];
  /** Closes the menu: Tab does, the keys back where they were (no key reaches what is behind it). */
  onClose?: () => void;
}) {
  const boundary = usePaneBoundary();
  const popup = useRef<HTMLDivElement | null>(null);
  // As WAI-ARIA's menu button opens one: the focus on its checked entry (the paragraph's style), else
  // its first, whether it was opened with the pointer or the keys.
  const opened = useCallback((el: HTMLDivElement | null) => {
    popup.current = el;
    if (!el) return;
    const focus = () => {
      // Not over an entry the keys already went to.
      if (document.activeElement?.closest("[role^='menuitem']") && el.contains(document.activeElement)) return;
      const items = [...el.querySelectorAll<HTMLElement>("[role^='menuitem']:not([data-disabled])")];
      (items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0])?.focus({ preventScroll: true });
    };
    // At once, so the next key is the menu's; and after Base UI's own focus on the popup.
    focus();
    requestAnimationFrame(focus);
  }, []);
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        sideOffset={6}
        collisionBoundary={boundary}
        collisionPadding={0}
      >
        <MenuPrimitive.Popup
          {...chromeProps}
          data-slot="editor-popup"
          ref={opened}
          finalFocus={finalFocus}
          className={cn(POPUP, "max-h-(--available-height) min-w-32 overflow-y-auto p-1", className)}
          onKeyDown={(e) => {
            if (e.key !== "Tab" || !onClose) return;
            e.preventDefault();
            onClose();
          }}
          // The arrows, Home, End and a letter move the focus from the entry that has it (the checked one
          // it opened on), round at the ends; Enter and Space are the entries' own.
          onKeyDownCapture={(e) => {
            const items = [
              ...(popup.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not([data-disabled])") ?? []),
            ];
            const n = items.length;
            const at = items.indexOf(document.activeElement as HTMLElement);
            let to: number | undefined;
            if (e.key === "ArrowDown") to = (at + 1) % n;
            else if (e.key === "ArrowUp") to = at < 0 ? n - 1 : (at + n - 1) % n;
            else if (e.key === "Home") to = 0;
            else if (e.key === "End") to = n - 1;
            else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
              const starts = (i: HTMLElement) =>
                (i.textContent ?? "").trim().toLowerCase().startsWith(e.key.toLowerCase());
              const next = [...items.slice(at + 1), ...items.slice(0, at + 1)].find(starts);
              to = next ? items.indexOf(next) : -1;
            } else return;
            e.preventDefault();
            e.stopPropagation();
            if (to >= 0) items[to]?.focus({ preventScroll: false });
          }}
          {...props}
        >
          {children}
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

/** A popover's popup (shadcn's PopoverContent, kept inside the editor's pane). */
export function EditorPopoverContent({
  className,
  align = "start",
  anchor,
  ...props
}: PopoverPrimitive.Popup.Props & {
  align?: PopoverPrimitive.Positioner.Props["align"];
  anchor?: PopoverPrimitive.Positioner.Props["anchor"];
}) {
  const boundary = usePaneBoundary();
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        className="isolate z-50"
        align={align}
        sideOffset={6}
        anchor={anchor}
        collisionBoundary={boundary}
        collisionPadding={0}
      >
        <PopoverPrimitive.Popup
          {...chromeProps}
          data-slot="editor-popup"
          className={cn(POPUP, "max-h-(--available-height) overflow-y-auto p-1.5 text-sm", className)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

/**
 * A layer on the page for what floats over the pages (bars, panels, the find bar): above them, the
 * editor's chrome, and not on paper.
 */
export function EditorLayer({ children }: { children: ReactNode }) {
  // At once, not after a mount effect: what is in it is measured by its owner as it renders (the
  // chrome renders only in the browser, once the editor is there).
  if (typeof document === "undefined") return null;
  return createPortal(
    <div {...chromeProps} className="contents text-sm text-popover-foreground print:hidden">
      {children}
    </div>,
    document.body,
  );
}

/** A panel floating over the pages (a component's form, an equation's field): shadcn's popover look. */
export const PANEL = cn(
  POPUP,
  // Placed by its left and top as what it is by moves, at once.
  "fixed flex flex-col gap-2 p-2.5 text-sm transition-none",
);

/**
 * Closes a panel the editor places itself (a component's form) on a press outside it (not on
 * `ignore`, its button) and on Escape (`onEscape`, default `onClose`), which goes no further.
 */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  { ignore, onEscape = onClose }: { ignore?: RefObject<HTMLElement | null>; onEscape?: () => void } = {},
) {
  const latest = useRef({ onClose, onEscape });
  latest.current = { onClose, onEscape };
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || ignore?.current?.contains(t)) return;
      latest.current.onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The panel's alone: not the document's (it would drop the selection), nor a dialog's around the editor.
      e.stopPropagation();
      e.preventDefault();
      latest.current.onEscape();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [ref, ignore]);
}

/** An entry of a {@link SearchList}. */
export interface ListEntry {
  key: string;
  label: string;
  description?: string;
  icon?: string;
  group?: string;
  active?: boolean;
  /** A bigger icon in a box, as Plate's insert menu shows them. */
  large?: boolean;
  select(): void;
}

/**
 * A list under a search field: grouped under its groups' labels, the highlighted entry (moved by the
 * field's arrows) drawn as the pointer's.
 */
export function SearchList({
  entries,
  highlighted,
  onHighlight,
  label,
  listRef,
}: {
  entries: readonly ListEntry[];
  highlighted: number;
  onHighlight: (index: number) => void;
  label?: string;
  listRef?: RefObject<HTMLDivElement | null>;
}) {
  let lastGroup: string | undefined;
  return (
    <div ref={listRef} data-slot="search-list" className="min-h-0 overflow-y-auto">
      <div role="menu" aria-label={label}>
        {entries.length === 0 && <div className="px-2 py-2.5 text-muted-foreground">Nothing found</div>}
        {entries.map((e, i) => {
          const header = e.group && e.group !== lastGroup ? e.group : null;
          lastGroup = e.group;
          return (
            <div key={e.key}>
              {header && <div className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">{header}</div>}
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-highlighted={highlighted === i ? "" : undefined}
                data-active={e.active ? "" : undefined}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0"
                onMouseDown={keepFocus}
                onMouseEnter={() => onHighlight(i)}
                onClick={e.select}
              >
                {e.icon &&
                  (e.large ? (
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background">
                      <EditorIcon name={e.icon} />
                    </span>
                  ) : (
                    <EditorIcon name={e.icon} />
                  ))}
                <span className="min-w-0 flex-1">
                  {e.label}
                  {e.description && <small className="block text-xs text-muted-foreground">{e.description}</small>}
                </span>
                {e.active && <span className="ml-auto text-xs">✓</span>}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A search field over a list. */
export const SEARCH_FIELD =
  "mb-1 h-8 w-full shrink-0 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus:border-ring";
