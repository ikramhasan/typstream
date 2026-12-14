// The platform's keys, as the toolbars' tooltips and menus write them, and the attributes the editor's
// chrome carries so the editor can tell it from the rest of the page.

/** Whether shortcuts are the Mac's (⌘, ⌥). @beta */
export const APPLE: boolean =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/**
 * Find and replace's key: Ctrl+H, but ⌘⇧H on Apple platforms, where ⌘H hides the browser (Google
 * Docs' keys). @beta
 */
export const REPLACE_KEY: string = APPLE ? "Mod-Shift-h" : "Mod-h";

/** `Mod-Shift-x` as the platform writes it: `Ctrl+Shift+X`, or `⇧⌘X` on Apple's. @beta */
export const shortcutLabel = (shortcut: string | undefined): string | undefined => {
  if (!shortcut) return undefined;
  const parts = shortcut.split("-");
  const key = (parts.pop() ?? "").toUpperCase();
  if (APPLE) {
    const sym: Record<string, string> = { mod: "⌘", shift: "⇧", alt: "⌥", ctrl: "⌃" };
    return parts.map((p) => sym[p.toLowerCase()] ?? p).join("") + key;
  }
  const names: Record<string, string> = { mod: "Ctrl", shift: "Shift", alt: "Alt", ctrl: "Ctrl" };
  return [...parts.map((p) => names[p.toLowerCase()] ?? p), key].join("+");
};

/** A control's tooltip: what it does, and its keys (`Bold (Ctrl+B)`). @beta */
export const titleOf = (label: string, shortcut?: string | readonly string[]): string => {
  const keys = [shortcut ?? []].flat().map(shortcutLabel).join(", ");
  return keys ? `${label} (${keys})` : label;
};

/**
 * A press handler that keeps the focus where it is: a mousedown on a toolbar's button would take it
 * from the document, and the caret with it. Put it on every control that acts on the document. @beta
 */
export const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/**
 * Marks an element as the editor's chrome: a popover, menu or panel opened from it. When one closes
 * and leaves the focus nowhere (on the page's body), the keys go back to the document; a press in one
 * isn't a press outside an open equation's field. Spread on every popup's outermost element. @beta
 */
export const chromeProps = { "data-typst-editor-chrome": "" } as const;

/** Selectors of the attributes the headless layer's props put on the chrome. */
export const SEL = {
  root: "[data-typst-editor]",
  toolbar: "[data-typst-editor-toolbar]",
  floating: "[data-typst-editor-floating]",
  chrome: "[data-typst-editor-chrome]",
  pages: "[data-typst-editor-pages]",
} as const;
