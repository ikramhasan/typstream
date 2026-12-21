/// <reference lib="dom" />
// The editor this example installs from typstream's shadcn registry (components/typst-editor/, #176) on the
// real engine worker in Chromium, Firefox and WebKit, with its Tailwind CSS: the toolbars change the source,
// the insert menu adds tables and edu's components, a table's bar adds rows and columns, a component's
// settings edit its arguments, and the pages are drawn as the page view draws them. Ported from
// @typstream/editor-react's tests of the prebuilt <TypstEditor> it replaces.

import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { TypstreamPlugin } from "@typstream/core";
import { type EditorView, PALETTE } from "@typstream/editor-core";
import { edu } from "@typstream/edu";
import { createEngine, type Engine, fromWorker } from "@typstream/engine";
import { htmlCompat } from "@typstream/html-compat";
import { mindmap } from "@typstream/mindmap";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../app/globals.css";
import { insertBlock } from "@typstream/editor-core";
import { EditorPages, TypstEditorProvider, useTypstEditor } from "@typstream/editor-react";
import { FixedToolbarButtons } from "@/components/typst-editor/fixed-toolbar-buttons";
import { FixedToolbar, ToolbarEnd, ToolbarGroup } from "@/components/typst-editor/toolbar";
import {
  CommandButton,
  ItemButton,
  MarkButton,
  RedoButton,
  UndoButton,
} from "@/components/typst-editor/toolbar-buttons";
import { EditorOverlays, EditorRoot, TypstEditor, type TypstEditorProps } from "@/components/typst-editor/typst-editor";

const spawn = () =>
  fromWorker(
    () => new Worker(new URL("../../../../packages/engine/src/worker.ts", import.meta.url), { type: "module" }),
  );

const engines: Engine[] = [];
afterEach(() => {
  cleanup();
  for (const e of engines.splice(0)) e.dispose();
  // A test that scrolled the window mustn't leave the next one's document scrolled away (WebKit keeps the offset).
  window.scrollTo(0, 0);
});

const waitFor = async (check: () => boolean, ms = 10_000, what = "") => {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > ms) throw new Error(`timed out waiting ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};

/** An editor an app composes from the registry's pieces, with a fixed toolbar of its own. */
const Composed = ({ toolbar, className, ...options }: TypstEditorProps & { toolbar: ReactNode }) => {
  const editor = useTypstEditor(options);
  return (
    <TypstEditorProvider editor={editor}>
      <EditorRoot className={className}>
        <FixedToolbar>{toolbar}</FixedToolbar>
        <EditorPages />
        <EditorOverlays />
      </EditorRoot>
    </TypstEditorProvider>
  );
};

/**
 * Renders the editor (`<TypstEditor>`, or one composed with `toolbar` as its fixed toolbar's content)
 * and waits for its pages; returns its view and the last source it reported.
 */
const mount = async (
  source: string,
  plugins: TypstreamPlugin[] = [htmlCompat, edu],
  width = 820,
  { toolbar, ...extra }: Partial<TypstEditorProps> & { toolbar?: ReactNode } = {},
) => {
  const engine = createEngine({ spawn: spawn() });
  engines.push(engine);
  window.scrollTo(0, 0);
  let view: EditorView | null = null;
  const changes: string[] = [];
  const props: TypstEditorProps = {
    source,
    engine,
    plugins,
    layout: "fit-width",
    onReady: (v) => {
      view = v;
    },
    onChange: (s) => changes.push(s),
    ...extra,
  };
  render(
    <div style={{ width, padding: width < 400 ? 0 : 24 }}>
      {toolbar === undefined ? <TypstEditor {...props} /> : <Composed {...props} toolbar={toolbar} />}
    </div>,
  );
  await waitFor(() => !!(view as EditorView | null)?.layout, 30_000, "for the layout");
  const v = view as unknown as EditorView;
  return { view: v, changes };
};

/** Waits for the engine to lay out the editor's current text. */
const laidOut = (view: EditorView) =>
  waitFor(() => {
    const g = view.layout?.glyphs ?? [];
    return g.length > 0;
  });

/** The floating toolbar over the selection, where it is shown. */
const floatingBar = (): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>("[data-typst-editor-floating]");
  return el && getComputedStyle(el).visibility !== "hidden" ? el : null;
};

/** Waits for the floating toolbar to be placed over the selection. */
const floating = async (): Promise<HTMLElement> => {
  await waitFor(() => !!floatingBar(), 5000, "for the floating toolbar");
  return floatingBar() as HTMLElement;
};

/** A real click on a control of a toolbar, by where it is in it: the two toolbars' buttons share labels. */
const clickIn = async (toolbar: HTMLElement, control: HTMLElement) => {
  const t = toolbar.getBoundingClientRect();
  const c = control.getBoundingClientRect();
  await userEvent.click(toolbar, { position: { x: c.left + c.width / 2 - t.left, y: c.top + c.height / 2 - t.top } });
};

/** Where the character at a source offset is drawn, from the editor's corner. */
const pointOf = (view: EditorView, offset: number) => {
  const at = view.layoutOffset(offset);
  const g = view.layout?.glyphs.find((g) => g.from === at);
  if (!g) throw new Error(`no glyph at ${offset}`);
  const r = view.toClient({ page: g.page, x: g.x, y: g.y - g.ascent / 2, width: g.width, height: 1 }) as DOMRect;
  const host = view.element.getBoundingClientRect();
  return { x: r.left + r.width / 4 - host.left, y: r.top - host.top };
};

const fixedBar = () => screen.getByRole("toolbar", { name: "Formatting" });

/** Waits for the menus (or lists) to go: Base UI takes a closed popup away a frame or two after it closes. */
const gone = (role: "menu" | "listbox" = "menu") =>
  waitFor(() => !screen.queryByRole(role), 5000, `for the ${role} to go`);

/** A control's name: its label, else its text (a button that shows its name, Insert). */
const nameOf = (el: Element): string => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();

/** The toolbar's controls in `container` named `name`. */
const named = (container: HTMLElement, name: string): HTMLElement[] =>
  [...container.querySelectorAll<HTMLElement>("button, input")].filter((el) => nameOf(el) === name);

/** The ribbon's tab named `name` (Home, Insert, View), shown. */
const showTab = async (name: string) => {
  const tab = screen.getByRole("tab", { name });
  if (tab.getAttribute("aria-selected") !== "true") await userEvent.click(tab);
  await waitFor(() => tab.getAttribute("aria-selected") === "true", 5000, `for the ${name} tab`);
  await frames();
};

/** A control of the fixed toolbar's tab shown, by its name: in the row or, where it didn't fit, in its ⋮ menu. */
const toolHere = async (name: string): Promise<HTMLElement | null> => {
  // The row as laid out for the toolbar's latest render: which groups it has room for.
  await frames();
  const shown = named(fixedBar(), name)[0];
  if (shown) return shown;
  const more = () => screen.queryByRole("toolbar", { name: "More formatting" });
  const button = within(fixedBar()).queryByRole("button", { name: "More" });
  if (!more() && !button) return null;
  if (!more()) await clickIn(fixedBar(), button as HTMLElement);
  await waitFor(() => !!more(), 5000, "for the ⋮ menu");
  const found = named(more() as HTMLElement, name)[0] ?? null;
  // Not there: the ⋮ menu closed again by its button, as it was (an Escape would reach the document after it).
  if (!found) {
    await clickIn(fixedBar(), within(fixedBar()).getByRole("button", { name: "More" }));
    await waitFor(() => !more(), 5000, "for the ⋮ menu to close");
  }
  return found;
};

/**
 * A control of the fixed toolbar by its name, on the tab shown or another (shown for it), in the row
 * or, where it didn't fit, in the row its ⋮ menu opens (opened for it).
 */
const tool = async (name: string): Promise<HTMLElement> => {
  const here = await toolHere(name);
  if (here) return here;
  for (const tab of screen.queryAllByRole("tab")) {
    if (tab.getAttribute("aria-selected") === "true") continue;
    await showTab(tab.textContent ?? "");
    const found = await toolHere(name);
    if (found) return found;
  }
  throw new Error(`no ${name} in the toolbar`);
};

/** The bar by the selected component, where it is shown. */
const componentBar = (): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>('[data-slot="component-bar"]');
  return el && getComputedStyle(el).visibility !== "hidden" ? el : null;
};

/** Waits for the bar of the component a teacher calls `label`. */
const barOf = async (label: string): Promise<HTMLElement> => {
  await waitFor(() => componentBar()?.getAttribute("aria-label") === label, 5000, `for the bar of ${label}`);
  return componentBar() as HTMLElement;
};

/** Where `source` is in the document. */
const rangeOf = (view: EditorView, source: string): [number, number] => {
  const from = view.state.text.indexOf(source);
  if (from < 0) throw new Error(`no ${source} in the document`);
  return [from, from + source.length];
};

/** Selects `source` whole, as a click on a component does. */
const selectNode = (view: EditorView, source: string) => {
  const [anchor, head] = rangeOf(view, source);
  act(() => view.select({ anchor, head, node: true }));
  view.focus();
};

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const unionOf = (rects: readonly Box[]): Box => {
  if (rects.length === 0) throw new Error("nothing laid out there");
  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
};

const apart = (a: Box, b: Box) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
const within1 = (inner: Box, outer: Box) =>
  inner.left >= outer.left - 1 &&
  inner.right <= outer.right + 1 &&
  inner.top >= outer.top - 1 &&
  inner.bottom <= outer.bottom + 1;

/** The editor's pane: what its bars, forms and menus stay inside. */
const paneBox = (view: EditorView): Box =>
  (view.element.closest("[data-typst-editor]") as HTMLElement).getBoundingClientRect();

const formula = () => screen.getByRole("textbox", { name: /Formula/ }) as HTMLTextAreaElement;
const equationPanel = () => screen.queryByRole("dialog", { name: "Equation" });
/** Waits `n` frames, and for React to render what they set: the toolbars follow the view a frame late. */
const frames = (n = 2) =>
  act(
    () =>
      new Promise<void>((done) => {
        const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
        step(n);
      }),
  );

describe("<TypstEditor>", () => {
  it("shows the fixed toolbar and the pages, and bolds from the toolbar", async () => {
    const { view } = await mount("= Fractions\n\nAdd the fractions below.");
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeTruthy();
    // The page view paints at the next frame (or in idle time), after the layout arrives.
    await waitFor(
      () => document.querySelectorAll(".typstream-page canvas").length === 1,
      10_000,
      "for the page's canvas",
    );
    act(() => view.select({ anchor: 13, head: 16 }));
    await userEvent.click(screen.getAllByRole("button", { name: "Bold" })[0] as HTMLElement);
    expect(view.state.text).toBe("= Fractions\n\n*Add* the fractions below.");
    await page.screenshot({ path: "screenshots/toolbar.png" });
  });

  it("inserts a table from the insert menu and adds a row and a column from its bar", async () => {
    const { view } = await mount("A table:");
    act(() => view.select({ anchor: 8, head: 8 }));
    await userEvent.click(await tool("Insert"));
    await userEvent.click(screen.getByRole("menuitem", { name: /^Table/ }));
    expect(view.state.text).toContain("#table(");
    await laidOut(view);
    await waitFor(() => !!screen.queryByRole("button", { name: "Add a row below" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a row below" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a column right" }));
    expect(view.state.text).toContain("columns: (1fr, 1fr, 1fr, 1fr)");
    expect(view.state.text.match(/\n {2}\[/g)?.length).toBe(3);
    await page.screenshot({ path: "screenshots/table.png" });
  });

  it("inserts an edu question, types its text and sets its points on its bar", async () => {
    const { view } = await mount("= Quiz\n\nIntro.");
    act(() => view.select({ anchor: 14, head: 14 }));
    view.focus();
    await userEvent.click(await tool("Insert"));
    await userEvent.click(screen.getByRole("menuitem", { name: /^Question/ }));
    expect(view.state.text).toContain("#question(points: 1)[");
    // The sample text is selected: what is typed replaces it.
    await userEvent.keyboard("What is 2 + 2?");
    expect(view.state.text).toContain("[\n  What is 2 + 2?\n]");
    // A number is on the bar, not in a form behind Settings (it has no other settings).
    const bar = await barOf("Question");
    expect(within(bar).queryByRole("button", { name: "Settings" })).toBeNull();
    const points = within(bar).getByRole("textbox", { name: /Points/ });
    await userEvent.fill(points, "3");
    expect(view.state.text).toContain("#question(points: 3)[");
    // Enter gives the keys back to the document.
    await userEvent.keyboard("{Enter}");
    expect(view.focused).toBe(true);
    await page.screenshot({ path: "screenshots/question.png" });
  });

  it("puts the caret in a new multiple choice's first option, and in a new matching's first cell", async () => {
    const { view } = await mount("= Quiz\n\nIntro.");
    act(() => view.select({ anchor: 14, head: 14 }));
    view.focus();
    await userEvent.click(await tool("Insert"));
    await userEvent.click(screen.getByRole("menuitem", { name: /^Multiple choice/ }));
    // The first option's sample is selected: what is typed is that option, not a paragraph after the component.
    await userEvent.keyboard("Light");
    expect(view.state.text).toContain("#mcq([Light], [Second option], [Third option], answer: 1)");
    act(() => view.select({ anchor: view.state.text.length, head: view.state.text.length }));
    await userEvent.click(await tool("Insert"));
    await userEvent.click(screen.getByRole("menuitem", { name: /^Matching/ }));
    await userEvent.keyboard("Ideas");
    expect(view.state.text).toContain("([Ideas], [its match]),");
  });

  it("edits a mind map's topics on the page", async () => {
    const { view } = await mount("#mindmap[\n  Plants\n  - Roots\n  - Leaves\n]", [htmlCompat, edu, mindmap]);
    const at = view.state.text.indexOf("Leaves") + "Leaves".length;
    const g = view.layout?.glyphs.find((g) => g.to === at);
    expect(g).toBeDefined();
    act(() => view.select({ anchor: at, head: at }));
    view.focus();
    await userEvent.keyboard("{Enter}Stem");
    expect(view.state.text).toBe("#mindmap[\n  Plants\n  - Roots\n  - Leaves\n  - Stem\n]");
    await page.screenshot({ path: "screenshots/mindmap.png" });
  });

  it("links a selection from the toolbar's field", async () => {
    const { view } = await mount("Read the guide today.");
    act(() => view.select({ anchor: 5, head: 14 }));
    view.focus();
    // The fixed toolbar's (the floating one over the selection has one too), in its ⋮ menu in this width.
    const link = await tool("Link");
    // A DOM click: the two buttons share a label, which a locator can't tell apart.
    act(() => link.click());
    // By its role: the layers on the page's body come and go, so a path to the field wouldn't hold.
    await userEvent.type(page.getByRole("textbox", { name: "Link to" }), "https://typst.app{Enter}");
    expect(view.state.text).toBe('Read #link("https://typst.app")[the guide] today.');
  });

  it("inserts from the slash menu, and edits an equation in its field", async () => {
    const { view } = await mount("Intro.\n\n");
    act(() => view.select({ anchor: view.state.text.length, head: view.state.text.length }));
    view.focus();
    await userEvent.keyboard("/");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Equation/ }), 5000, "for the slash menu");
    // The filter is typed into the document, which keeps the focus.
    await userEvent.keyboard("equation");
    expect(view.focused).toBe(true);
    // The menu follows the document once a frame (WebKit's may come after the keys are in).
    await waitFor(() => screen.getAllByRole("menuitem").length < 4, 5000, "for the filtered menu");
    await userEvent.keyboard("{Enter}");
    // A new equation is selected whole, with its field: typing goes into its formula.
    expect(view.state.text).toBe("Intro.\n\n$ x $");
    expect(view.state.selection.node).toBe(true);
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Formula/ }), 5000, "for the formula");
    await userEvent.keyboard("a^2 + b^2 = c^2");
    expect(view.state.text).toBe("Intro.\n\n$ a^2 + b^2 = c^2 $");
    await laidOut(view);
    await page.screenshot({ path: "screenshots/equation.png" });
    // Emptied and closed, it goes rather than staying as an invisible `$ $`.
    const field = screen.getByRole("textbox", { name: /Formula/ });
    await userEvent.clear(field);
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe("Intro.\n\n");
  });

  it("leaves the caret after an equation whose last word was quoted on closing", async () => {
    const { view } = await mount("Intro.\n\n$ x $ and more");
    act(() => view.select({ anchor: 8, head: 13, node: true }));
    view.focus();
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Formula/ }), 5000, "for the formula");
    await userEvent.keyboard("v = dist");
    // The word being typed is text on the page (math has no `dist`): never an error there, and
    // never a formula without it.
    expect(view.state.text).toBe('Intro.\n\n$ v = "dist" $ and more');
    expect((screen.getByRole("textbox", { name: /Formula/ }) as HTMLTextAreaElement).value).toBe("v = dist");
    await laidOut(view);
    expect(view.errors).toEqual([]);
    await userEvent.keyboard("{Enter}");
    // Closing writes the word as typed, and the compiler says whether math knows it.
    await waitFor(() => view.state.text === 'Intro.\n\n$ v = "dist" $ and more', 10_000, "for the quoted word");
    expect(screen.queryByRole("dialog", { name: "Equation" })).toBeNull();
    // After the equation as it is now, not where it ended before the quotes.
    expect(view.state.selection).toMatchObject({ anchor: 22, head: 22 });
    expect(view.state.selection.node).toBeFalsy();
  });

  it("sets a passage's font from the font picker's search, and the document's when all of it is selected", async () => {
    const file = (bytes: number) => [{ path: "a.ttf", style: "normal", weight: [100, 900], bytes }];
    const index = {
      version: 1,
      base: "https://fonts.invalid/",
      families: {
        "alpha sans": { name: "Alpha Sans", files: file(1000) },
        "beta serif": { name: "Beta Serif", files: file(1000) },
        "heavy sans": { name: "Heavy Sans", files: file(9_000_000) },
      },
    };
    const fonts: TypstreamPlugin = {
      key: "test-fonts",
      editor: {
        fonts: {
          label: "Test fonts",
          families: ["Alpha Sans"],
          index: `data:application/json,${encodeURIComponent(JSON.stringify(index))}`,
          aliases: { Arial: "Beta Serif" },
        },
      },
    };
    const { view } = await mount("Hello world.", [htmlCompat, fonts]);
    // Showing the family, named Font.
    const button = () => screen.getByRole("button", { name: "Font" });
    // Before any edit, with no font in the source: the one the pages have, once they are laid out.
    await waitFor(() => button().textContent === "Libertinus Serif", 5000, "for the laid-out font");
    act(() => view.select({ anchor: 6, head: 11 }));
    await userEvent.click(button());
    // The short lists: Typst's own families and the plugin's.
    expect(screen.getByRole("menuitem", { name: "Libertinus Serif" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Alpha Sans" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Beta Serif" })).toBeNull();
    // The search finds the index's other families, but not one the engine wouldn't load.
    await userEvent.keyboard("heavy");
    await waitFor(() => !!screen.queryByText("Nothing found"));
    await userEvent.keyboard("{Control>}a{/Control}beta");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: "Beta Serif" }), 5000, "for the index");
    // By the name a family stands in for, too.
    await userEvent.keyboard("{Control>}a{/Control}arial");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: "Beta Serif Like Arial" }));
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe('Hello #text(font: "Beta Serif")[world].');
    expect(view.focused).toBe(true);
    await waitFor(() => button().textContent === "Beta Serif");
    // All of the document: its own rule, and no passage keeps a font.
    act(() => view.select({ anchor: 0, head: view.state.text.length }));
    // Two fonts in the source: the button names the one the pages show (the test's families have no files,
    // so Typst's), or none.
    await waitFor(() => ["Font", "Libertinus Serif"].includes(button().textContent ?? ""));
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("menuitem", { name: "Alpha Sans" }));
    expect(view.state.text).toBe('#set text(font: "Alpha Sans")\n\nHello world.');
    await waitFor(() => button().textContent === "Alpha Sans");
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("menuitem", { name: "Default" }));
    expect(view.state.text).toBe("Hello world.");
    // No font in the source: the pages' own.
    await waitFor(() => button().textContent === "Libertinus Serif");
  });

  it("mounts once without plugins, keeping its history while it is typed into", async () => {
    const engine = createEngine({ spawn: spawn() });
    engines.push(engine);
    const views: EditorView[] = [];
    const Host = () => {
      const [source, setSource] = useState("Plain text.");
      // No plugins: the editor must not reopen on the re-render every change makes.
      return <TypstEditor source={source} engine={engine} onChange={setSource} onReady={(v) => views.push(v)} />;
    };
    render(<Host />);
    await waitFor(() => !!views[0]?.layout, 30_000, "for the layout");
    const view = views[0] as EditorView;
    act(() => view.select({ anchor: 6, head: 6 }));
    view.focus();
    await userEvent.keyboard("old ");
    await new Promise((r) => setTimeout(r, 300));
    expect(views).toHaveLength(1);
    expect(view.state.text).toBe("Plain old text.");
    expect(view.history.canUndo).toBe(true);
  });

  it("takes a source from outside that equals one it reported earlier (the app's own undo)", async () => {
    const engine = createEngine({ spawn: spawn() });
    engines.push(engine);
    const views: EditorView[] = [];
    let discard = () => {};
    const Host = () => {
      const [source, setSource] = useState("A");
      discard = () => setSource("A");
      return <TypstEditor source={source} engine={engine} onChange={setSource} onReady={(v) => views.push(v)} />;
    };
    render(<Host />);
    await waitFor(() => !!views[0]?.layout, 30_000, "for the layout");
    const view = views[0] as EditorView;
    act(() => view.select({ anchor: 1, head: 1 }));
    view.focus();
    // "Ax", back to "A" (reported twice now), then on to "Abc".
    await userEvent.keyboard("x{Backspace}bc");
    await waitFor(() => view.state.text === "Abc", 5_000, "for the keys");
    await new Promise((r) => setTimeout(r, 100));
    act(() => discard());
    await waitFor(() => view.state.text === "A", 5_000, "for the app's source");
  });

  it("opens the link's field from the floating toolbar, which stays while the field has the focus", async () => {
    const { view } = await mount("Read the guide today.");
    view.focus();
    act(() => view.select({ anchor: 5, head: 14 }));
    const bar = await floating();
    await clickIn(bar, within(bar).getByRole("button", { name: "Link" }));
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the link's field");
    const field = screen.getByRole("textbox", { name: /Link to/ });
    await waitFor(() => document.activeElement === field, 5000, "for the field's focus");
    await frames();
    expect(floatingBar()).toBe(bar);
    // What is typed goes into the field, not over the selected words.
    await userEvent.keyboard("https://typst.app");
    expect(view.state.text).toBe("Read the guide today.");
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe('Read #link("https://typst.app")[the guide] today.');
    expect(view.focused).toBe(true);
  });

  it("gives an open toolbar menu the keys: arrows, Home and End, letters, Enter, Space and Tab", async () => {
    const { view } = await mount("First line.\n\nSecond line.");
    view.focus();
    act(() => view.select({ anchor: 3, head: 3 }));
    const styles = await tool("Styles");
    await clickIn(styles.closest('[role="toolbar"]') as HTMLElement, styles);
    const menu = await screen.findByRole("menu", { name: "Styles" });
    const entries = within(menu).getAllByRole("menuitemradio");
    const focused = () => (document.activeElement as HTMLElement).textContent ?? "";
    // The focus is on the paragraph's own style; no key reaches the document behind.
    expect(focused()).toMatch(/^Normal text/);
    await userEvent.keyboard("{ArrowDown}");
    expect(focused()).toMatch(/^Title/);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(entries[entries.length - 1]);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(entries[0]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(entries[entries.length - 1]);
    // A letter goes to the next entry starting with it; one that starts none does nothing.
    await userEvent.keyboard("n");
    expect(focused()).toMatch(/^Normal text/);
    await userEvent.keyboard("x{Backspace}{Delete}");
    expect(view.state.text).toBe("First line.\n\nSecond line.");
    expect(view.state.selection).toMatchObject({ anchor: 3, head: 3 });
    await userEvent.keyboard("{Home}{ArrowDown}{ArrowDown}{Enter}");
    expect(view.state.text).toBe("= First line.\n\nSecond line.");
    await gone();
    expect(view.focused).toBe(true);

    // Tab closes a menu and changes nothing; Space picks as Enter does.
    const changeCase = await tool("Change case");
    await userEvent.click(changeCase);
    expect(await screen.findByRole("menu", { name: "Change case" })).toBeTruthy();
    expect(changeCase.getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Tab}");
    await gone();
    expect(view.state.text).toBe("= First line.\n\nSecond line.");
    expect(view.focused).toBe(true);
    act(() => view.select({ anchor: 16, head: 16 }));
    await userEvent.click(changeCase);
    // Base UI mounts a menu's popup a frame or two after the press.
    await waitFor(() => !!screen.queryByRole("menu", { name: "Change case" }), 5000, "for the menu");
    await userEvent.keyboard("u");
    expect(focused()).toMatch(/^UPPERCASE/);
    await userEvent.keyboard(" ");
    // The word at the caret.
    expect(view.state.text).toBe("= First line.\n\nSECOND line.");

    // The swatches are a grid: Left and Right along a row, Up and Down between rows.
    const from = view.state.text.indexOf("SECOND");
    act(() => view.select({ anchor: from, head: from + 6 }));
    const colour = await tool("Text colour");
    await clickIn(colour.closest('[role="toolbar"]') as HTMLElement, colour);
    const swatches = within(screen.getByRole("listbox", { name: "Text colour" })).getAllByRole("option");
    // From Reset (no colour yet) into the grid, then down a row.
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowDown}");
    expect(document.activeElement).toBe(swatches[11]);
    const hex = PALETTE.find((c) => c.label === (document.activeElement as HTMLElement).title)?.value;
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe(`= First line.\n\n#text(fill: rgb("${hex}"))[SECOND] line.`);
    await gone("listbox");
  });

  it("keeps the selection when Escape closes a toolbar menu", async () => {
    const { view } = await mount("First line.\n\nSecond line.");
    view.focus();
    act(() => view.select({ anchor: 0, head: 5 }));
    for (const title of ["Styles", "Font size", "Change case"]) {
      const control = await tool(title);
      await clickIn(control.closest('[role="toolbar"]') as HTMLElement, control);
      await waitFor(() => !!screen.queryByRole("menu"), 5000, `for the menu of ${title}`);
      await userEvent.keyboard("{Escape}");
      await gone();
      expect(view.state.selection).toMatchObject({ anchor: 0, head: 5 });
      expect(view.focused).toBe(true);
    }
    const highlight = await tool("Highlight colour");
    await clickIn(highlight.closest('[role="toolbar"]') as HTMLElement, highlight);
    expect(screen.getByRole("listbox")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await gone("listbox");
    // The keys are the document's again, on the selection as it was.
    await userEvent.keyboard("Last");
    expect(view.state.text).toBe("Last line.\n\nSecond line.");
  });

  it("opens the slash menu at the caret, and leaves a `/` that wasn't for it as typed", async () => {
    const { view } = await mount("Intro.\n\n");
    const end = () => view.state.text.length;
    act(() => view.select({ anchor: end(), head: end() }));
    view.focus();
    await userEvent.keyboard("/");
    await waitFor(() => !!screen.queryByRole("menu", { name: "Insert" }), 5000, "for the slash menu");
    await frames();
    const caret = (view.element.querySelector(".typstream-editor-caret") as HTMLElement).getBoundingClientRect();
    const menu = (
      screen.getByRole("menu", { name: "Insert" }).closest('[data-slot="editor-popup"]') as HTMLElement
    ).getBoundingClientRect();
    expect(caret.height).toBeGreaterThan(0);
    expect(menu.top).toBeGreaterThanOrEqual(caret.bottom);
    expect(menu.top - caret.bottom).toBeLessThan(16);
    expect(Math.abs(menu.left - caret.left)).toBeLessThan(24);
    // A filter that matches nothing: no menu, and at its first space the `/` is text for good.
    await userEvent.keyboard("2");
    await waitFor(() => !screen.queryByRole("menu"), 5000, "for the menu to go");
    await userEvent.keyboard(" = 0.5");
    await frames();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(view.state.text).toBe("Intro.\n\n\\/2 = 0.5");
    expect(view.focused).toBe(true);
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}");
    await frames();
    expect(view.state.text).toBe("Intro.\n\n\\/");
    expect(screen.queryByRole("menu")).toBeNull();

    // Escape closes the menu and keeps the `/` and the filter as text; the keys stay the document's.
    await userEvent.keyboard("{Backspace}/eq");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Equation/ }), 5000, "for the slash menu");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => !screen.queryByRole("menu"), 5000, "for the menu to go");
    await userEvent.keyboard("ual");
    expect(view.state.text).toBe("Intro.\n\n\\/equal");
    // An empty line is written `~`, and takes the menu as an empty one does.
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe("Intro.\n\n\\/equal\n\n~");

    // `/` after text on its line is a fraction's, never the menu's.
    await userEvent.keyboard("1/2");
    await frames();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(view.state.text).toBe("Intro.\n\n\\/equal\n\n1/2");

    // The arrows choose, Enter inserts in place of the `/` and its filter; one undo brings them back.
    await userEvent.keyboard("{Enter}/table");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Table/ }), 5000, "for the slash menu");
    const first = () => screen.getAllByRole("menuitem").findIndex((e) => e.hasAttribute("data-highlighted"));
    expect(first()).toBe(0);
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}{ArrowDown}");
    await waitFor(() => first() === 1, 5000, "for the highlight to move");
    await userEvent.keyboard("{ArrowUp}{Enter}");
    const before = "Intro.\n\n\\/equal\n\n1/2\n\n";
    expect(view.state.text.startsWith(before)).toBe(true);
    expect(view.state.text.slice(before.length)).not.toContain("/");
    expect(view.state.text.length).toBeGreaterThan(before.length);
    expect(screen.queryByRole("menu")).toBeNull();
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(view.state.text).toBe(`${before}\\/`);

    // A press outside it closes it, a toolbar button's too (the button keeps the document's focus).
    await userEvent.keyboard("{Enter}/eq");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Equation/ }), 5000, "for the slash menu");
    const text = view.state.text;
    // On the toolbar, past its buttons: nothing is done, and the document keeps the focus.
    const bar = screen.getByRole("toolbar");
    const box = bar.getBoundingClientRect();
    await userEvent.click(bar, { position: { x: box.width - 4, y: box.height / 2 } });
    await waitFor(() => !screen.queryByRole("menu"), 5000, "for the menu to go");
    expect(view.state.text).toBe(text);
    expect(view.focused).toBe(true);
  });

  it("shows the floating toolbar once the pointer is released, clear of the selection's line", async () => {
    // What shows as the button comes up, heard before the editor hears it: a listener older than its own.
    const atRelease: boolean[] = [];
    const onUp = () => atRelease.push(!!document.querySelector("[data-typst-editor-floating]"));
    window.addEventListener("pointerup", onUp, true);
    const { view } = await mount("= Fractions\n\nAdd the fractions below, then check them.\n\nThen the next ones.");
    const from = pointOf(view, view.state.text.indexOf("fractions"));
    const to = pointOf(view, view.state.text.indexOf("check"));
    await userEvent.dragAndDrop(view.element, view.element, { sourcePosition: from, targetPosition: to });
    window.removeEventListener("pointerup", onUp, true);
    expect(view.state.text.slice(view.state.from, view.state.to)).toMatch(/^f?ractions below, then/);
    expect(atRelease).toEqual([false]);
    const bar = (await floating()).getBoundingClientRect();
    const line = view.selectionRects()[0] as DOMRect;
    // Above the selection, with a gap: the pointer on the selection's line isn't on a button.
    expect(bar.bottom).toBeLessThanOrEqual(line.top - 8);
    expect(bar.bottom).toBeGreaterThan(line.top - 24);
    // A selection made with the keys shows it at once, as before.
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => !floatingBar(), 5000, "for the toolbar to go");
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    await floating();
  });

  it("puts the floating toolbar below a selection under the fixed toolbar, and hides it when that scrolls away", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of the worksheet.`).join("\n\n");
    const { view } = await mount(lines);
    const at = view.state.text.indexOf("Paragraph 12");
    view.focus();
    act(() => view.select({ anchor: at, head: at + 9 }));
    const fixed = () => fixedBar().getBoundingClientRect();
    const line = () => view.selectionRects()[0] as DOMRect;
    const bar = () => (floatingBar() as HTMLElement).getBoundingClientRect();
    await floating();
    expect(bar().bottom).toBeLessThanOrEqual(line().top - 8);
    // The toolbar is placed again on the scroll's event, a frame later.
    const scrollBy = async (y: number) => {
      window.scrollBy(0, y);
      await frames(3);
    };
    // The line a little under the fixed toolbar: above it, the toolbar would cover the fixed one.
    await scrollBy(line().top - 40);
    await scrollBy(line().top - fixed().bottom - 30);
    expect(line().top - fixed().bottom).toBeCloseTo(30, 0);
    expect(bar().top).toBeGreaterThanOrEqual(line().bottom + 8);
    expect(bar().top).toBeLessThan(line().bottom + 24);
    // The line under the fixed toolbar, then far above it: no toolbar over the fixed one.
    await scrollBy(line().bottom - fixed().top - 10);
    expect(floatingBar()).toBeNull();
    await scrollBy(300);
    expect(floatingBar()).toBeNull();
    // Back in view, it is back.
    await scrollBy(-window.scrollY);
    expect(bar().bottom).toBeLessThanOrEqual(line().top - 8);
    expect(bar().bottom).toBeGreaterThan(line().top - 24);
  });

  it("keeps the floating toolbar and a component's bar apart, and both off the fixed toolbar, as the page scrolls", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of the worksheet.`);
    lines[11] = "#question(points: 1)[\n  Balance these equations.\n]";
    const { view } = await mount(lines.join("\n\n"));
    const at = view.state.text.indexOf("Balance");
    view.focus();
    act(() => view.select({ anchor: at, head: at + 7 }));
    const line = () => view.selectionRects()[0] as DOMRect;
    const fixed = () => fixedBar().getBoundingClientRect();
    await floating();
    await barOf("Question");
    const check = () => {
      const bar = componentBar()?.getBoundingClientRect();
      const float = floatingBar()?.getBoundingClientRect();
      if (bar && float) expect(apart(bar, float)).toBe(true);
      if (bar) expect(bar.top).toBeGreaterThanOrEqual(fixed().bottom);
      if (float) expect(float.top).toBeGreaterThanOrEqual(fixed().bottom);
      return { bar, float };
    };
    // In the middle of the pane: both show, the bar above its question.
    const middle = check();
    const box = unionOf(view.boxesOf(...rangeOf(view, "#question(points: 1)[\n  Balance these equations.\n]")));
    expect(middle.bar && middle.float).toBeTruthy();
    expect((middle.bar as DOMRect).bottom).toBeLessThanOrEqual(box.top);
    // The question's line just under the fixed toolbar: no room above it for either.
    for (let i = 0; i < 2; i++) {
      window.scrollBy(0, line().top - fixed().bottom - 6);
      await frames(3);
    }
    expect(line().top - fixed().bottom).toBeLessThan(12);
    const under = check();
    expect(under.bar && under.float).toBeTruthy();
    const moved = unionOf(view.boxesOf(...rangeOf(view, "#question(points: 1)[\n  Balance these equations.\n]")));
    expect((under.bar as DOMRect).top).toBeGreaterThanOrEqual(moved.bottom);
    // Scrolled away: neither is left over the fixed toolbar or the pane.
    window.scrollBy(0, 400);
    await frames(3);
    expect(componentBar()).toBeNull();
    expect(floatingBar()).toBeNull();
  });

  it("reaches the fixed toolbar with Alt+F10: one Tab stop, the arrows, Escape back to the selection", async () => {
    const { view } = await mount("First line.\n\nSecond line.");
    view.focus();
    act(() => view.select({ anchor: 0, head: 5 }));
    const controls = () => [...fixedBar().querySelectorAll<HTMLButtonElement>("button")];
    const enabled = () => controls().filter((b) => !b.disabled);
    const stops = () => controls().filter((b) => b.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    await userEvent.keyboard("{Alt>}{F10}{/Alt}");
    // The first control that can do something (Insert; Undo and Redo have nothing to do yet).
    expect(document.activeElement).toBe(enabled()[0]);
    expect(controls().find((b) => b.getAttribute("aria-label") === "Undo")?.disabled).toBe(true);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(enabled()[1]);
    expect(stops()).toEqual([enabled()[1]]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(enabled()[enabled().length - 1]);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(enabled()[0]);
    await userEvent.keyboard("{ArrowLeft}{Home}");
    expect(document.activeElement).toBe(enabled()[0]);
    expect(view.state.text).toBe("First line.\n\nSecond line.");
    await userEvent.keyboard("{Escape}");
    expect(view.focused).toBe(true);
    expect(view.state.selection).toMatchObject({ anchor: 0, head: 5 });
    // A control pressed from the keys acts on that selection.
    await userEvent.keyboard("{Alt>}{F10}{/Alt}");
    const bold = within(fixedBar()).getByRole("button", { name: "Bold" });
    for (let i = 0; i < 20 && document.activeElement !== bold; i++) await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(bold);
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe("*First* line.\n\nSecond line.");
  });

  it("opens the link's field on Ctrl+K, makes a Heading 4 on Ctrl+Alt+4, and shows shortcuts in the menus", async () => {
    const { view } = await mount("Read the guide today.");
    view.focus();
    // At a caret in a word: the field, for the word, as the Link button opens it; Escape leaves the word be.
    act(() => view.select({ anchor: 2, head: 2 }));
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field at a caret");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => !screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field to close");
    expect(view.state.text).toBe("Read the guide today.");
    act(() => view.select({ anchor: 5, head: 14 }));
    await floating();
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(
      () => document.activeElement === screen.queryByRole("textbox", { name: /Link to/ }),
      5000,
      "for the field",
    );
    await userEvent.keyboard("https://typst.app{Enter}");
    expect(view.state.text).toBe('Read #link("https://typst.app")[the guide] today.');
    // With the caret in a link: its field, with the link in it.
    const inside = view.state.text.indexOf("guide") + 2;
    act(() => view.select({ anchor: inside, head: inside }));
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field");
    expect((screen.getByRole("textbox", { name: /Link to/ }) as HTMLInputElement).value).toBe("https://typst.app");
    await userEvent.keyboard("{Escape}");
    expect(view.focused).toBe(true);
    // Its keys, for assistive technology (and in its tooltip).
    expect((await tool("Link")).getAttribute("aria-keyshortcuts")).toBe("Control+K");
    // The button is drawn as on in a link, and only there.
    await frames();
    expect((await tool("Link")).hasAttribute("data-active")).toBe(true);

    act(() => view.select({ anchor: 2, head: 2 }));
    await frames();
    expect((await tool("Link")).hasAttribute("data-active")).toBe(false);
    await userEvent.keyboard("{Control>}{Alt>}4{/Alt}{/Control}");
    expect(view.state.text).toBe('==== Read #link("https://typst.app")[the guide] today.');
    const styles = await tool("Styles");
    await clickIn(styles.closest('[role="toolbar"]') as HTMLElement, styles);
    expect((await screen.findByRole("menuitemradio", { name: /^Heading 4/ })).textContent).toBe("Heading 4Ctrl+Alt+4");
    await userEvent.keyboard("{Escape}");
    await gone();
    // Word's alignment buttons, each with its keys.
    for (const [name, keys] of [
      ["Align left", "Control+Shift+L"],
      ["Center", "Control+Shift+E"],
      ["Align right", "Control+Shift+R"],
    ])
      expect((await tool(name)).getAttribute("aria-keyshortcuts")).toBe(keys);
  });

  it("keeps the fixed toolbar's height and the floating toolbar inside a narrow editor", async () => {
    const { view } = await mount("= Fractions\n\nAdd the fractions below, then check them.", [htmlCompat, edu], 320);
    const root = () => (view.element.closest("[data-typst-editor]") as HTMLElement).getBoundingClientRect();
    const height = () => fixedBar().getBoundingClientRect().height;
    view.focus();
    act(() => view.select({ anchor: 20, head: 20 }));
    await frames();
    const one = height();
    // Two rows of buttons, whatever the selection makes them say.
    expect(one).toBeLessThan(90);
    expect(fixedBar().getBoundingClientRect().width).toBeLessThanOrEqual(root().width);
    for (const [anchor, head] of [
      [2, 11],
      [13, 40],
      [0, view.state.text.length],
    ] as const) {
      act(() => view.select({ anchor, head }));
      const bar = (await floating()).getBoundingClientRect();
      await frames();
      expect(height()).toBe(one);
      expect(bar.left).toBeGreaterThanOrEqual(root().left);
      expect(bar.right).toBeLessThanOrEqual(root().right);
    }
    // What the row has no room for is in its ⋮ menu, as Google Docs' is: nothing is cut off.
    const row = fixedBar().querySelector('[data-slot="toolbar-row"]') as HTMLElement;
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    expect(within(fixedBar()).getByRole("button", { name: "More" })).toBeTruthy();
    expect((await tool("Bold")).closest("[aria-label='More formatting']")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    view.focus();
    await userEvent.keyboard("{Alt>}{F10}{/Alt}{End}");
    // The toolbar's end (a plugin's switch) is in view; the row's last control is the one before it.
    const end = fixedBar().querySelector('[data-slot="toolbar-end"]') as HTMLElement | null;
    if (end?.contains(document.activeElement)) {
      expect((document.activeElement as HTMLElement).getBoundingClientRect().right).toBeLessThanOrEqual(root().right);
      await userEvent.keyboard("{ArrowLeft}");
    }
    const last = document.activeElement as HTMLElement;
    expect(row.contains(last)).toBe(true);
    expect(last.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().right + 1);
    await page.screenshot({ path: "screenshots/narrow.png" });
  });
});

describe("<TypstEditor>: settings forms", () => {
  it("writes only a count its component takes, says what fits, and gives the keys back on Tab", async () => {
    const { view } = await mount("= Quiz\n\n#answer-lines(count: 2)\n\nAfter.");
    selectNode(view, "#answer-lines(count: 2)");
    const bar = await barOf("Answer lines");
    // The count is on the bar; the answer, a text, in its form.
    const lines = within(bar).getByRole("textbox", { name: /^Lines/ }) as HTMLInputElement;
    await userEvent.click(within(bar).getByRole("button", { name: "Settings" }));
    // The keyboard is in the form's first field.
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /^Answer/ }));
    // By its component: inside the pane, over neither the component nor the fixed toolbar.
    await frames();
    const form = (document.querySelector('[data-slot="component-form"]') as HTMLElement).getBoundingClientRect();
    const box = unionOf(view.boxesOf(...rangeOf(view, "#answer-lines(count: 2)")));
    expect(within1(form, paneBox(view))).toBe(true);
    expect(apart(form, box)).toBe(true);
    expect(apart(form, fixedBar().getBoundingClientRect())).toBe(true);
    expect(
      Math.min(Math.abs(form.top - box.bottom), Math.abs(form.bottom - bar.getBoundingClientRect().top)),
    ).toBeLessThan(24);

    // Half a line and a 31st of 30: not written, and the source keeps the count it had.
    await page.screenshot({ path: "screenshots/settings.png" });
    // Tab past the form's last field closes it: the keys are the document's again.
    await userEvent.keyboard("{Tab}");
    await waitFor(() => !document.querySelector('[data-slot="component-form"]'), 5000, "for the form to close");
    expect(view.focused).toBe(true);
    // On the bar, the field says what fits (in its tooltip) and keeps what it can't take out of the source.
    for (const refused of ["2.5", "31", "0", "-4", "many"]) {
      await userEvent.fill(lines, refused);
      expect(lines.getAttribute("aria-invalid")).toBe("true");
      expect(lines.closest("label")?.title).toBe("A whole number from 1 to 30.");
      expect(view.state.text).toContain("#answer-lines(count: 2)");
    }
    await userEvent.fill(lines, "12");
    expect(lines.getAttribute("aria-invalid")).toBeNull();
    expect(view.state.text).toContain("#answer-lines(count: 12)");
  });

  it("gives a size typed without a unit its field's unit, and refuses what isn't a size", async () => {
    const { view } = await mount("Fill in #blank(answer: [seven], width: 4em) here.");
    selectNode(view, "#blank(answer: [seven], width: 4em)");
    const bar = await barOf("Blank");
    await userEvent.click(within(bar).getByRole("button", { name: "Settings" }));
    const answer = screen.getByRole("textbox", { name: /^Answer/ }) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(answer);
    const width = screen.getByRole("textbox", { name: /^Width/ }) as HTMLInputElement;
    await userEvent.fill(width, "6");
    expect([width.value, screen.queryByRole("alert")?.textContent, view.state.text]).toEqual([
      "6",
      undefined,
      "Fill in #blank(answer: [seven], width: 6em) here.",
    ]);
    // What isn't a size is not written: the blank is as wide as it was before the field was typed in.
    for (const refused of ["2 apples", "0", "-3cm", "9000cm"]) {
      await userEvent.fill(width, refused);
      expect(width.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByRole("alert").textContent).not.toMatch(/[#$[\]]/);
      expect(view.state.text).toBe("Fill in #blank(answer: [seven], width: 4em) here.");
    }
    await userEvent.fill(width, "2,5cm");
    expect(view.state.text).toBe("Fill in #blank(answer: [seven], width: 2.5cm) here.");
    // Shift+Tab before the first field closes it too.
    answer.focus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await waitFor(() => !document.querySelector('[data-slot="component-form"]'), 5000, "for the form to close");
    expect(view.focused).toBe(true);
  });

  it("shows an answer that is a formula as its words, read-only, and never flattens it", async () => {
    const source = 'Salt is #blank(answer: ce("2Na + Cl2 -> 2NaCl")).';
    const { view } = await mount(source);
    selectNode(view, '#blank(answer: ce("2Na + Cl2 -> 2NaCl"))');
    const bar = await barOf("Blank");
    await userEvent.click(within(bar).getByRole("button", { name: "Settings" }));
    const answer = screen.getByRole("textbox", { name: /^Answer/ }) as HTMLTextAreaElement;
    expect(answer.readOnly).toBe(true);
    // Its words, without the Typst around them.
    expect(answer.value).toBe("2Na + Cl2 -> 2NaCl");
    const form = document.querySelector('[data-slot="component-form"]') as HTMLElement;
    expect(form.textContent).toContain("This has a formula or formatting, so it can't be changed here.");
    expect(form.textContent).not.toMatch(/ce\(|[#"]/);
    // The keyboard starts in the first field that can be typed in, and typing there leaves the answer.
    const width = screen.getByRole("textbox", { name: /^Width/ }) as HTMLInputElement;
    expect(document.activeElement).toBe(width);
    await userEvent.keyboard("5");
    expect(view.state.text).toBe('Salt is #blank(answer: ce("2Na + Cl2 -> 2NaCl"), width: 5em).');
    // Asked for, it is written again as plain text.
    await userEvent.click(within(form).getByRole("button", { name: "Write it again as plain text" }));
    expect(view.state.text).toBe("Salt is #blank(width: 5em).");
    await waitFor(() => !(screen.getByRole("textbox", { name: /^Answer/ }) as HTMLTextAreaElement).readOnly);
    await userEvent.fill(screen.getByRole("textbox", { name: /^Answer/ }), "NaCl");
    expect(view.state.text).toBe("Salt is #blank(width: 5em, answer: [NaCl]).");
  });
});

describe("<TypstEditor>: what a component's package draws", () => {
  /**
   * The lines a package drew (glyphs that show none of the document's text), top to bottom then
   * left to right, each one's glyphs left to right: a multiple choice's `(a) H₂O`, then `(b) NaCl`.
   */
  const drawnLines = (view: EditorView) => {
    type G = NonNullable<EditorView["layout"]>["glyphs"][number];
    const lines = new Map<number, G[]>();
    for (const g of view.layout?.glyphs ?? []) if (g.from < 0) lines.set(g.line, [...(lines.get(g.line) ?? []), g]);
    return [...lines.values()]
      .map((glyphs) => glyphs.sort((a, b) => a.x - b.x))
      .sort((a, b) => (a[0] as G).y - (b[0] as G).y || (a[0] as G).x - (b[0] as G).x);
  };
  /** A real click on a glyph of the page. */
  const clickGlyph = async (view: EditorView, g: ReturnType<typeof drawnLines>[number][number] | undefined) => {
    if (!g) throw new Error("no such glyph");
    const r = view.toClient({ page: g.page, x: g.x, y: g.y - g.ascent / 2, width: g.width, height: 1 }) as DOMRect;
    const host = view.element.getBoundingClientRect();
    await userEvent.click(view.element, { position: { x: r.left + r.width / 4 - host.left, y: r.top - host.top } });
  };

  it("opens the field of a formula among a multiple choice's options from one click on it", async () => {
    const source = 'Which is water?\n\n#mcq(ce("H2O"), ce("NaCl"), answer: 1)\n\nAnd salt?';
    const { view } = await mount(source);
    // `(a) H₂O`: brackets round a letter, then the formula.
    await clickGlyph(view, drawnLines(view)[0]?.[3]);
    await waitFor(() => !!screen.queryByRole("textbox", { name: /^Formula/ }), 5000, "for the field");
    expect(view.state.text).toBe('Which is water?\n\n#mcq([#ce("H2O")], [#ce("NaCl")], answer: 1)\n\nAnd salt?');
    expect(view.state.text.slice(view.state.from, view.state.to)).toBe('#ce("H2O")');
    // Its field is open, with the keyboard in it, the caret after the formula: no Settings to click first,
    // and one panel, its name and Delete on top, not a bar besides.
    const panel = screen.getByRole("dialog", { name: "Chemical formula" });
    expect(within(panel).getByRole("button", { name: "Delete the chemical formula" })).toBeTruthy();
    expect(componentBar()).toBeNull();
    const field = screen.getByRole("textbox", { name: /^Formula/ }) as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart]).toEqual(["H2O", 3]);
    await userEvent.keyboard("2");
    expect(view.state.text).toContain('#mcq([#ce("H2O2")], [#ce("NaCl")], answer: 1)');
    await userEvent.keyboard("{Escape}");
    await page.screenshot({ path: "screenshots/option-formula.png" });
    // A click on an option's letter is on the multiple choice.
    await waitFor(() => view.laidOut, 5000, "for the pages");
    await clickGlyph(view, drawnLines(view)[1]?.[1]);
    await barOf("Multiple choice");
    expect(view.state.selection.node).toBe(true);
  });

  it("leaves a multiple choice as it is written after a click on an option's letter", async () => {
    const source = 'Which is water?\n\n#mcq(ce("H2O"), ce("NaCl"), answer: 1)';
    const { view, changes } = await mount(source);
    await clickGlyph(view, drawnLines(view)[1]?.[1]);
    await barOf("Multiple choice");
    await waitFor(() => view.laidOut && view.state.text === source, 5000, "for the source as it was");
    expect(view.state.selection).toEqual({ anchor: source.indexOf("#mcq"), head: source.length, node: true });
    // The app's source ends as it began.
    await frames();
    expect(changes.at(-1) ?? source).toBe(source);
  });

  it("adds and removes a matching's pairs with Tab and Backspace, each cell text on the page", async () => {
    const source = "#matching(\n  ([Dog], [chien]),\n  ([Cat], [chat]),\n)";
    const { view } = await mount(source);
    // A cell is text on the page: a click puts the caret in it.
    const at = pointOf(view, view.state.text.indexOf("[Cat]") + 3);
    await userEvent.click(view.element, { position: at });
    await barOf("Matching");
    await userEvent.keyboard("t");
    expect(view.state.text).toContain("([Catt], [chat]),");
    // Tab past the last cell adds a pair; Backspace in it, still empty, takes it away.
    const last = view.state.text.indexOf("[chat]") + "[chat".length;
    act(() => view.select({ anchor: last, head: last }));
    view.focus();
    await userEvent.keyboard("{Tab}");
    expect(view.state.text).toContain("  ([Catt], [chat]),\n  ([~], [~]),\n)");
    await userEvent.keyboard("Bird");
    expect(view.state.text).toContain("([Bird], [~]),");
    await userEvent.keyboard("{Backspace>4/}{Backspace}");
    expect(view.state.text).toBe("#matching(\n  ([Dog], [chien]),\n  ([Catt], [chat]),\n)");
  });

  it("sets a component's choices and yes/no on its bar, a title that is the kind's name following it", async () => {
    const source = '#callout(kind: "note", title: [Note])[Mind the units.]\n\n#true-false(answer: true)[Ice floats.]';
    const { view } = await mount(source);
    selectNode(view, '#callout(kind: "note", title: [Note])[Mind the units.]');
    const bar = await barOf("Callout");
    await userEvent.selectOptions(within(bar).getByRole("combobox", { name: /Kind/ }), "Warning");
    expect(view.state.text).toContain('#callout(kind: "warning", title: [Warning])[Mind the units.]');
    // One step: Undo brings back both.
    view.undo();
    expect(view.state.text).toBe(source);
    // A title of the teacher's own stays.
    act(() => view.setText(source.replace("[Note]", "[Units]")));
    selectNode(view, '#callout(kind: "note", title: [Units])[Mind the units.]');
    await userEvent.selectOptions(within(await barOf("Callout")).getByRole("combobox", { name: /Kind/ }), "Tip");
    expect(view.state.text).toContain('#callout(kind: "tip", title: [Units])');
    // Two choices are buttons, the one written pressed.
    selectNode(view, "#true-false(answer: true)[Ice floats.]");
    const tf = await barOf("True or false");
    const no = within(tf).getByRole("button", { name: "False" });
    expect(within(tf).getByRole("button", { name: "True" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(no);
    expect(view.state.text).toContain("#true-false(answer: false)[Ice floats.]");
    // The keys stay the document's.
    expect(view.focused).toBe(true);
  });

  it("marks a multiple choice's correct option by its letter on the bar", async () => {
    const { view } = await mount("#mcq([Venus], [Mercury], [Mars], answer: 1)");
    const at = view.state.text.indexOf("Mars") + 1;
    act(() => view.select({ anchor: at, head: at }));
    view.focus();
    const bar = await barOf("Multiple choice");
    expect(within(bar).getByRole("button", { name: "Correct option: a" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(within(bar).getByRole("button", { name: "Correct option: b" }));
    expect(view.state.text).toBe("#mcq([Venus], [Mercury], [Mars], answer: 2)");
    // An option more: a letter more.
    await userEvent.keyboard("{End}{Enter}Earth");
    await waitFor(() => !!within(bar).queryByRole("button", { name: "Correct option: d" }), 5000, "for d");
  });

  it("shows the answers on the pages while its switch is on, to edit there, the document unchanged", async () => {
    const source = "Water boils at #blank(answer: [100]) °C.";
    const { view } = await mount(source);
    const answers = () => screen.getByRole("button", { name: "Show answers" });
    expect(answers().getAttribute("aria-pressed")).toBe("false");
    // Hidden: the answer isn't on the page.
    expect(view.boxesOf(source.indexOf("100"), source.indexOf("100") + 3)).toEqual([]);
    await userEvent.click(answers());
    expect(answers().getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => view.boxesOf(source.indexOf("100"), source.indexOf("100") + 3).length > 0, 10_000, "for it");
    expect(view.state.text).toBe(source);
    // A click on it puts the caret in it.
    await userEvent.click(view.element, { position: pointOf(view, source.indexOf("100") + 2) });
    await userEvent.keyboard("{Backspace}{Backspace}21");
    expect(view.state.text).toBe("Water boils at #blank(answer: [210]) °C.");
    await page.screenshot({ path: "screenshots/answers.png" });
    await userEvent.click(answers());
    await waitFor(() => view.boxesOf(source.indexOf("100"), source.indexOf("100") + 3).length === 0, 10_000, "gone");
  });

  it("shows its switch on when the app's inputs show the answers, and hides them when it is turned off", async () => {
    const source = "Water boils at #blank(answer: [100]) °C.";
    const { view } = await mount(source, [htmlCompat, edu], 820, { inputs: { showAnswers: "true" } });
    const answers = () => screen.getByRole("button", { name: "Show answers" });
    const shown = () => view.boxesOf(source.indexOf("100"), source.indexOf("100") + 3).length > 0;
    await waitFor(shown, 10_000, "for the answer");
    expect(answers().getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(answers());
    expect(answers().getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => !shown(), 10_000, "for the answer to go");
    await userEvent.click(answers());
    await waitFor(shown, 10_000, "for the answer again");
  });
});

describe("<TypstEditor>: bars and names", () => {
  it("names every component in the teacher's words, with one outline and its bar by it", async () => {
    const source = [
      "First words.",
      "#line(length: 100%)",
      'Water is #ce("H2O") and ice.',
      "#table(\n  columns: 2,\n  [A], [B],\n  [C], [D],\n)",
      "#circle(radius: 6pt)",
      "#pagebreak()",
      "Last words.",
    ].join("\n\n");
    const { view } = await mount(source);
    const cases: [string, string][] = [
      ["#line(length: 100%)", "Divider"],
      ['#ce("H2O")', "Chemical formula"],
      ["#circle(radius: 6pt)", "Component"],
      ["#pagebreak()", "Page break"],
    ];
    for (const [src, label] of cases) {
      selectNode(view, src);
      const bar = (await barOf(label)).getBoundingClientRect();
      await frames();
      // The teacher's name, never the function's.
      expect((componentBar() as HTMLElement).textContent).not.toMatch(/line\(|pagebreak|circle|ce\b/);
      expect(
        within(componentBar() as HTMLElement).getByRole("button", { name: `Delete the ${label.toLowerCase()}` }),
      ).toBeTruthy();
      // One outline, around the component.
      expect([label, view.element.querySelectorAll(".typstream-editor-component").length]).toEqual([label, 1]);
      const boxes = view.boxesOf(...rangeOf(view, src));
      if (boxes.length === 0) continue;
      const box = unionOf(boxes);
      // The bar by it: above, or below where there is no room above; in the pane, off the fixed toolbar.
      expect(apart(bar, box)).toBe(true);
      expect(Math.min(Math.abs(box.top - bar.bottom), Math.abs(bar.top - box.bottom))).toBeLessThan(16);
      expect(within1(bar, paneBox(view))).toBe(true);
      expect(apart(bar, fixedBar().getBoundingClientRect())).toBe(true);
    }
    // A chemical formula's field opens on Enter (and on a click).
    selectNode(view, '#ce("H2O")');
    await barOf("Chemical formula");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /^Formula/ }), 5000, "for the field");
    const field = screen.getByRole("textbox", { name: /^Formula/ }) as HTMLInputElement;
    expect(field.value).toBe("H2O");
    await userEvent.fill(field, "CO2");
    expect(view.state.text).toContain('Water is #ce("CO2") and ice.');
    await page.screenshot({ path: "screenshots/bars.png" });
  });

  it("opens a formula's field on a click or Enter, never on a key that selected it", async () => {
    const source = 'Salt is #ce("NaCl") here.';
    const { view } = await mount(source);
    const end = source.indexOf(" here");
    act(() => view.select({ anchor: end, head: end }));
    view.focus();
    // Backspace beside it selects it; its field stays shut, so the next Backspace deletes it, not its last letter.
    await userEvent.keyboard("{Backspace}");
    await barOf("Chemical formula");
    await frames();
    expect(screen.queryByRole("textbox", { name: /^Formula/ })).toBeNull();
    expect(view.focused).toBe(true);
    // Enter opens it, the keyboard in it.
    await userEvent.keyboard("{Enter}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /^Formula/ }), 5000, "for the field");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /^Formula/ }));
    expect(view.state.text).toBe(source);
    // Shift+Tab out of it closes it too: the panel's Delete, above the field, isn't among its keys.
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await waitFor(() => view.focused, 5000, "for the keys back on the page");
    expect(screen.queryByRole("textbox", { name: /^Formula/ })).toBeNull();
    expect(view.state.text).toBe(source);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /^Formula/ }), 5000, "for the field");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => view.focused, 5000, "for the keys back on the page");
    expect(view.state.selection.node).toBe(true);
    // One click on it, still selected, opens the field again.
    const box = unionOf(view.boxesOf(source.indexOf("#ce"), source.indexOf(" here")));
    const host = view.element.getBoundingClientRect();
    await userEvent.click(view.element, {
      position: { x: (box.left + box.right) / 2 - host.left, y: (box.top + box.bottom) / 2 - host.top },
    });
    await waitFor(() => !!screen.queryByRole("textbox", { name: /^Formula/ }), 5000, "for the field again");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => view.focused, 5000, "for the keys back on the page");
    expect(view.state.selection.node).toBe(true);
    await userEvent.keyboard("{Backspace}");
    expect(view.state.text).toBe("Salt is  here.");
  });

  it("puts a table's bar and its ➕ on the table as it is drawn, not on the line it stands on", async () => {
    const { view } = await mount("Before.\n\n#table(\n  columns: 2,\n  [A], [B],\n  [C], [D],\n)\n\nAfter.");
    const cell = view.state.text.indexOf("[A]") + 1;
    view.focus();
    act(() => view.select({ anchor: cell, head: cell }));
    const bar = (await barOf("Table")).getBoundingClientRect();
    await waitFor(
      () => document.querySelectorAll('[data-slot="table-edge"]').length === 2,
      5000,
      "for the table's edges",
    );
    const [from, to] = [view.state.text.indexOf("#table("), view.state.text.indexOf("\n\nAfter.")];
    const box = unionOf(view.boxesOf(from, to));
    const pane = paneBox(view);
    // Two narrow columns: the table is far narrower than the page.
    expect(box.right - box.left).toBeLessThan((pane.right - pane.left) / 3);
    // The outline is drawn with the overlay, a frame after the selection (WebKit can be later still).
    await waitFor(
      () => view.element.querySelectorAll(".typstream-editor-component").length === 1,
      5000,
      "for the outline",
    );
    const outline = (view.element.querySelector(".typstream-editor-component") as HTMLElement).getBoundingClientRect();
    expect(Math.abs(outline.right - box.right)).toBeLessThan(6);
    const centre = (label: string) => {
      const r = screen.getByRole("button", { name: label }).getBoundingClientRect();
      return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    };
    // On its bottom border, in its middle; on its right border, in its middle.
    expect(Math.abs(centre("Add a row").y - box.bottom)).toBeLessThan(2);
    expect(Math.abs(centre("Add a row").x - (box.left + box.right) / 2)).toBeLessThan(2);
    expect(Math.abs(centre("Add a column").x - box.right)).toBeLessThan(2);
    expect(Math.abs(centre("Add a column").y - (box.top + box.bottom) / 2)).toBeLessThan(2);
    expect(bar.bottom).toBeLessThanOrEqual(box.top);
    expect(box.top - bar.bottom).toBeLessThan(16);
    await userEvent.click(screen.getByRole("button", { name: "Add a column" }));
    expect(view.state.text).toContain("columns: 3");
    await page.screenshot({ path: "screenshots/table-edges.png" });
  });

  it("says so when an address can't be a link, and leaves the words as they were", async () => {
    const { view } = await mount("Read the guide today.");
    act(() => view.select({ anchor: 5, head: 14 }));
    view.focus();
    const link = await tool("Link");
    act(() => link.click());
    // By its role: the layers on the page's body come and go (the floating toolbar's), so a path to it wouldn't hold.
    const locator = page.getByRole("textbox", { name: "Link to" });
    const field = () => screen.getByRole("textbox", { name: /Link to/ });
    await userEvent.type(locator, "javascript:alert(1){Enter}");
    expect(screen.getByRole("alert").textContent).toMatch(/This address can't be used/);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(view.state.text).toBe("Read the guide today.");
    // Typing again takes the message away; a good address is taken.
    await userEvent.clear(locator);
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.type(locator, "https://typst.app{Enter}");
    expect(view.state.text).toBe('Read #link("https://typst.app")[the guide] today.');
  });
});

describe("<TypstEditor>: menus and the toolbar's state", () => {
  it("moves through the insert menu with the arrows, around its ends, Home and End, the item in view", async () => {
    const { view } = await mount("Intro.\n\nSecond line.");
    view.focus();
    act(() => view.select({ anchor: 6, head: 6 }));
    await userEvent.click(await tool("Insert"));
    const items = () => screen.getAllByRole("menuitem");
    const at = () => items().findIndex((e) => e.hasAttribute("data-highlighted"));
    const inView = () => {
      const item = (items()[at()] as HTMLElement).getBoundingClientRect();
      const list = (
        document.querySelector('[data-slot="editor-popup"] [data-slot="search-list"]') as HTMLElement
      ).getBoundingClientRect();
      return item.top >= list.top - 1 && item.bottom <= list.bottom + 1;
    };
    expect(at()).toBe(0);
    // The caret stays drawn where the item will go, while the search has the keyboard.
    const caret = view.element.querySelector(".typstream-editor-caret") as HTMLElement;
    expect(view.element.hasAttribute("data-typstream-inserting")).toBe(true);
    expect(view.focused).toBe(false);
    expect(getComputedStyle(caret).display).not.toBe("none");
    expect(caret.getBoundingClientRect().height).toBeGreaterThan(0);
    // Up from the first is the last, scrolled into view; Down from it the first again.
    await userEvent.keyboard("{ArrowUp}");
    await frames();
    expect(at()).toBe(items().length - 1);
    expect(inView()).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    await frames();
    expect(at()).toBe(0);
    expect(inView()).toBe(true);
    await userEvent.keyboard("{End}");
    await frames();
    expect(at()).toBe(items().length - 1);
    expect(inView()).toBe(true);
    await userEvent.keyboard("{Home}{ArrowDown}{ArrowDown}");
    expect(at()).toBe(2);
    // Words a teacher looks for find what the editor calls otherwise.
    for (const [query, label] of [
      ["bullet", "Bulleted list"],
      ["heading", "Heading 1"],
      ["fraction", "Equation"],
      ["text box", "Callout"],
    ] as const) {
      await userEvent.fill(screen.getByRole("textbox", { name: "Search what to insert" }), query);
      expect((items()[0] as HTMLElement).textContent?.startsWith(label)).toBe(true);
    }
    await userEvent.keyboard("{Escape}");
    await frames();
    expect(view.element.hasAttribute("data-typstream-inserting")).toBe(false);
  });

  it("opens the slash menu after a space and in a table's cell, and puts a block there as the insert menu does", async () => {
    const { view } = await mount("One two\n\n#table(\n  columns: 2,\n  [A], [],\n)");
    view.focus();
    act(() => view.select({ anchor: 7, head: 7 }));
    const menu = () => screen.queryByRole("menu", { name: "Insert" });
    // In a word it is a `/`.
    await userEvent.keyboard("/");
    await frames();
    expect(menu()).toBeNull();
    expect(view.state.text.startsWith("One two/\n")).toBe(true);
    // After a space, the menu: the item takes the place of the `/` and its filter.
    await userEvent.keyboard("{Backspace} /divid");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Divider/ }), 5000, "for the slash menu");
    // The menu follows the typing a frame late.
    await waitFor(() => screen.getAllByRole("menuitem").length === 1, 5000, "for the menu's one match");
    await userEvent.keyboard("{Enter}");
    expect(menu()).toBeNull();
    expect(view.state.text).not.toContain("/");
    expect(view.state.text.startsWith("One two")).toBe(true);
    expect(view.state.text).toContain("#line(length: 100%)");
    // An empty cell is where a word could start.
    const cell = view.state.text.indexOf("[]") + 1;
    act(() => view.select({ anchor: cell, head: cell }));
    await userEvent.keyboard("/bla");
    await waitFor(() => !!screen.queryByRole("menuitem", { name: /^Blank/ }), 5000, "for the cell's slash menu");
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toContain("[A], [#blank(answer: [answer])]");
  });

  it("disables what can't be done where the caret is: Center in a list's item", async () => {
    const { view } = await mount("A paragraph.\n\n- First item\n- Second item");
    view.focus();
    const alignButton = await tool("Center");
    const align = () => alignButton as HTMLButtonElement;
    act(() => view.select({ anchor: 3, head: 3 }));
    await frames();
    expect(align().disabled).toBe(false);
    const item = view.state.text.indexOf("First") + 2;
    act(() => view.select({ anchor: item, head: item }));
    await frames();
    expect(align().disabled).toBe(true);
    // The keys' way to it does nothing either, so the button doesn't lie.
    await userEvent.keyboard("{Control>}{Shift>}e{/Shift}{/Control}");
    expect(view.state.text).toBe("A paragraph.\n\n- First item\n- Second item");
    // Back in the paragraph, it can again.
    act(() => view.select({ anchor: 3, head: 3 }));
    await frames();
    expect(align().disabled).toBe(false);
  });

  it("keeps the caret in the document on a press on a greyed button or on the toolbar's empty room", async () => {
    const { view } = await mount("A paragraph.");
    await userEvent.click(view.element, { position: pointOf(view, 2) });
    expect(view.focused).toBe(true);
    const bar = fixedBar();
    const redo = within(bar).getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(redo.disabled).toBe(true);
    await clickIn(bar, redo);
    expect(view.focused).toBe(true);
    await userEvent.keyboard("Q");
    expect(view.state.text).toContain("Q");
    // Between two controls, on a separator.
    await clickIn(bar, bar.querySelector('[data-slot="separator"]') as HTMLElement);
    expect(view.focused).toBe(true);
    // The room beside the pages, in the editor's box.
    const root = view.element.closest("[data-typst-editor]") as HTMLElement;
    const toolbar = bar.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    await userEvent.click(root, { position: { x: 3, y: toolbar.bottom - box.top + 3 } });
    expect(view.focused).toBe(true);
    await userEvent.keyboard("R");
    expect(view.state.text).toContain("QR");
  });

  it("keeps menus, forms and a table's controls inside a narrow editor", async () => {
    const source = "= Quiz\n\n#answer-lines(count: 2)\n\n#table(\n  columns: 2,\n  [A], [B],\n)";
    const { view } = await mount(source, [htmlCompat, edu], 320);
    const pane = () => paneBox(view);
    const inside = (el: Element | null) => {
      const r = (el as Element).getBoundingClientRect();
      return r.left >= pane().left - 1 && r.right <= pane().right + 1;
    };
    view.focus();
    act(() => view.select({ anchor: 6, head: 6 }));
    await userEvent.click(await tool("Insert"));
    await frames();
    expect(inside(document.querySelector('[data-slot="editor-popup"]'))).toBe(true);
    await userEvent.keyboard("{Escape}");
    selectNode(view, "#answer-lines(count: 2)");
    const bar = await barOf("Answer lines");
    expect(inside(bar)).toBe(true);
    await userEvent.click(within(bar).getByRole("button", { name: "Settings" }));
    await frames();
    expect(inside(document.querySelector('[data-slot="component-form"]'))).toBe(true);
    await userEvent.keyboard("{Escape}");
    const cell = view.state.text.indexOf("[A]") + 1;
    act(() => view.select({ anchor: cell, head: cell }));
    view.focus();
    expect(inside(await barOf("Table"))).toBe(true);
    await waitFor(
      () => document.querySelectorAll('[data-slot="table-edge"]').length > 0,
      5000,
      "for the table's edges",
    );
    for (const edge of document.querySelectorAll('[data-slot="table-edge"]')) expect(inside(edge)).toBe(true);
    await page.screenshot({ path: "screenshots/narrow-components.png" });
  });
});

describe("<TypstEditor>: the equation's field", () => {
  /** A new equation after `Intro.`, from the insert menu. */
  const insertEquation = async (label: RegExp = /^Inline equation/) => {
    const mounted = await mount("Intro.\n\nSecond line.");
    mounted.view.focus();
    act(() => mounted.view.select({ anchor: 6, head: 6 }));
    await userEvent.click(await tool("Insert"));
    await userEvent.click(screen.getByRole("menuitem", { name: label }));
    await waitFor(() => !!equationPanel() && document.activeElement === formula(), 5000, "for the formula's focus");
    return mounted;
  };

  it("takes the keyboard for a new equation, its sample selected, and keeps the page's formula while one is unfinished", async () => {
    const { view } = await insertEquation();
    expect(view.state.text).toBe("Intro.$x$\n\nSecond line.");
    expect([formula().selectionStart, formula().selectionEnd]).toEqual([0, 1]);
    await userEvent.keyboard("x^");
    // Not a formula yet: the page keeps the last one, and the field says so without alarm.
    expect(view.state.text).toBe("Intro.$x$\n\nSecond line.");
    expect(formula().getAttribute("aria-invalid")).toBeNull();
    expect((equationPanel() as HTMLElement).textContent).toContain("Not finished yet");
    // Done on it stays, and says what is missing: nothing is cut off silently.
    await userEvent.keyboard("{Enter}");
    expect(equationPanel()).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Something is missing at the end.");
    expect(formula().getAttribute("aria-invalid")).toBe("true");
    expect(formula().value).toBe("x^");
    expect(document.activeElement).toBe(formula());
    await userEvent.keyboard("2");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(view.state.text).toBe("Intro.$x^2$\n\nSecond line.");
    // Done leaves the caret after the equation: what is typed next is the paragraph's.
    await userEvent.keyboard("{Enter}");
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
    expect(view.focused).toBe(true);
    expect(view.state.selection).toMatchObject({ anchor: 11, head: 11 });
    await userEvent.keyboard(" ok");
    expect(view.state.text).toBe("Intro.$x^2$ ok\n\nSecond line.");
  });

  it("closes on a click on the page as Done does, the words of the formula as text", async () => {
    const { view } = await insertEquation(/^Equation/);
    expect(view.state.text).toBe("Intro.\n\n$ x $\n\nSecond line.");
    await userEvent.keyboard("v = speed");
    await laidOut(view);
    await userEvent.click(view.element, { position: pointOf(view, view.state.text.indexOf("line.")) });
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
    await waitFor(() => view.state.text === 'Intro.\n\n$ v = "speed" $\n\nSecond line.', 10_000, "for the word");
    // The click did its own: the caret is where it was, and the keys are the document's.
    expect(view.state.selection.node).toBeFalsy();
    expect(view.state.selection.head).toBeGreaterThan(view.state.text.indexOf("Second"));
    expect(view.focused).toBe(true);
    await waitFor(() => view.laidOut && view.errors.length === 0, 10_000, "for the page without an error");
  });

  it("keeps the last formula the page could show when the compiler refuses one, and says why", async () => {
    const { view } = await insertEquation();
    await userEvent.keyboard("a + b");
    await waitFor(() => view.laidOut, 5000, "for the layout");
    await userEvent.keyboard(" + sqrt()");
    // Parses, but a root of nothing is an error: the page goes back to what it showed.
    await waitFor(() => !!screen.queryByRole("alert"), 10_000, "for the message");
    expect(screen.getByRole("alert").textContent).toBe("Something is missing inside the brackets.");
    expect(formula().value).toBe("a + b + sqrt()");
    await waitFor(() => view.laidOut && view.errors.length === 0, 10_000, "for the page without the error");
    expect(view.state.text).not.toContain("sqrt()");
    expect(view.state.text).toContain("$a + b");
    // Done stays on it; Escape leaves with the page's formula.
    await userEvent.keyboard("{Enter}");
    expect(equationPanel()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
    expect(view.state.text).not.toContain("sqrt()");
    expect(view.focused).toBe(true);
  });

  it("sets a word with a subscript, or after a letter's dot, as text: the page never shows the error", async () => {
    const { view } = await insertEquation();
    // `CO_2` is `CO` with a 2 below it, and `k.zeq` is `k`, a dot and `zeq`: math knows neither word.
    await userEvent.keyboard("6 CO_2 + k.zeq = 1");
    await waitFor(() => view.state.text.startsWith('Intro.$6 "CO"_2 + k."zeq" = 1$'), 10_000, "for the words as text");
    await waitFor(() => view.laidOut && view.errors.length === 0, 10_000, "for the page without an error");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(formula().value).toBe('6 "CO"_2 + k."zeq" = 1');
  });

  it("sets the letters after a number apart, and a unit after one as text, left by Enter", async () => {
    const { view } = await insertEquation();
    // `2mx` is 2 and a word `mx` to math, which it doesn't know: a teacher means 2 times m times x. Enter
    // comes before the compiler has said so, and it names one word at a time.
    // `at` is math's @, which `v = u + at` doesn't mean.
    await userEvent.keyboard("v = 2mx + at + 3km");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => view.state.text.startsWith('Intro.$v = 2m x + a t + 3"km"$'), 10_000, "for the letters apart");
    await waitFor(() => view.laidOut && view.errors.length === 0, 10_000, "for the page without an error");
    expect(equationPanel()).toBeNull();
  });

  it("opens on an equation the page can't show, with its formula to mend", async () => {
    const { view } = await mount("Intro.\n\nBefore $a + sqrt()$ after.");
    await waitFor(() => view.errors.length > 0, 10_000, "for the error");
    selectNode(view, "$a + sqrt()$");
    await waitFor(() => !!screen.queryByRole("alert"), 5000, "for the panel's message");
    expect(formula().value).toBe("a + sqrt()");
    expect(screen.getByRole("alert").textContent).toBe(
      "The page can't show this formula. Change it here, or delete it.",
    );
    const panel = (equationPanel() as HTMLElement).getBoundingClientRect();
    expect(within1(panel, paneBox(view))).toBe(true);
    expect(apart(panel, fixedBar().getBoundingClientRect())).toBe(true);
    await userEvent.fill(formula(), "a + sqrt(2)");
    expect(view.state.text).toBe("Intro.\n\nBefore $a + sqrt(2)$ after.");
    await waitFor(() => view.laidOut && view.errors.length === 0, 10_000, "for the page");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves a formula nothing was typed into as the document has it", async () => {
    // The document's own `at` (math's @) isn't a teacher's `a` times `t`: only what is typed is read that way.
    const text = "Intro.\n\nBefore $x at y$ after.";
    const { view } = await mount(text);
    selectNode(view, "$x at y$");
    await waitFor(() => !!equationPanel(), 5000, "for the panel");
    formula().focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
    expect(view.state.text).toBe(text);
  });

  it("undoes in the field a burst of typing at a time, and never past what was typed there", async () => {
    const { view } = await insertEquation();
    await userEvent.keyboard("a+b");
    await new Promise((r) => setTimeout(r, 900));
    await userEvent.keyboard("+c");
    expect(view.state.text).toBe("Intro.$a+b+c$\n\nSecond line.");
    const undo = () => userEvent.keyboard("{Control>}z{/Control}");
    await undo();
    expect([formula().value, view.state.text]).toEqual(["a+b", "Intro.$a+b$\n\nSecond line."]);
    await undo();
    expect([formula().value, view.state.text]).toEqual(["x", "Intro.$x$\n\nSecond line."]);
    // Nothing more of the field's to undo: the document's undo would bring `a+b` back.
    await undo();
    await undo();
    expect([formula().value, view.state.text]).toEqual(["x", "Intro.$x$\n\nSecond line."]);
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect([formula().value, view.state.text]).toEqual(["a+b", "Intro.$a+b$\n\nSecond line."]);
    await userEvent.keyboard("{Control>}y{/Control}");
    expect([formula().value, view.state.text]).toEqual(["a+b+c", "Intro.$a+b+c$\n\nSecond line."]);
    await userEvent.keyboard("{Control>}y{/Control}");
    expect([formula().value, view.state.text]).toEqual(["a+b+c", "Intro.$a+b+c$\n\nSecond line."]);
    expect(document.activeElement).toBe(formula());
  });

  it("shows the document's formula when the document's undo reopens it, and writes nothing of its own", async () => {
    const { view } = await insertEquation();
    await userEvent.keyboard("a+b");
    await userEvent.keyboard("{Enter}");
    expect(view.state.text).toBe("Intro.$a+b$\n\nSecond line.");
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
    // The document's undo, a step at a time: each formula it comes to is the field's too.
    for (let i = 0; i < 4 && view.state.text !== "Intro.\n\nSecond line."; i++) {
      await userEvent.keyboard("{Control>}z{/Control}");
      const text = view.state.text;
      await frames(4);
      await new Promise((r) => setTimeout(r, 150));
      expect(view.state.text).toBe(text);
      if (equationPanel()) expect(`$${formula().value}$`).toBe(text.slice(6, text.indexOf("\n")));
    }
    expect(view.state.text).toBe("Intro.\n\nSecond line.");
    await waitFor(() => !equationPanel(), 5000, "for the panel to close");
  });

  it("keeps the keyboard in the formula and the field in place when the equation goes on its own line", async () => {
    const { view } = await insertEquation();
    await userEvent.keyboard("a+b");
    await waitFor(() => view.laidOut, 5000, "for the layout");
    await frames(3);
    const left = () => (equationPanel() as HTMLElement).getBoundingClientRect().left;
    const before = left();
    await userEvent.click(screen.getByRole("checkbox", { name: "On its own line" }));
    expect(view.state.text).toBe("Intro.$ a+b $\n\nSecond line.");
    expect(document.activeElement).toBe(formula());
    await waitFor(() => view.laidOut, 5000, "for the layout");
    await frames(3);
    expect(Math.abs(left() - before)).toBeLessThan(1);
    await userEvent.keyboard("+c");
    expect(view.state.text).toBe("Intro.$ a+b+c $\n\nSecond line.");
    // Done and what is typed next in one go: the keys after Enter are the paragraph's, none lost.
    await userEvent.keyboard("{Enter} so");
    expect(view.state.text).toBe("Intro.$ a+b+c $ so\n\nSecond line.");
  });

  it("takes text that comes without a key into the selected equation: over a new one's sample, after another's formula", async () => {
    const { view } = await mount("Intro. $x$ and $y + 1$ here.");
    const input = (data: string) =>
      act(() => {
        (document.activeElement as HTMLElement).dispatchEvent(
          new InputEvent("beforeinput", { data, inputType: "insertText", bubbles: true, cancelable: true }),
        );
      });
    selectNode(view, "$y + 1$");
    await waitFor(() => !!equationPanel(), 5000, "for the panel");
    // The keys are still the page's: a character from the picker is the formula's.
    expect(view.focused).toBe(true);
    input("²");
    expect(view.state.text).toBe("Intro. $x$ and $y + 1²$ here.");
    await waitFor(() => document.activeElement === formula(), 5000, "for the field's focus");
    await userEvent.keyboard("{Escape}");
    selectNode(view, "$x$");
    await waitFor(() => !!equationPanel() && formula().value === "x", 5000, "for the panel");
    const data = new DataTransfer();
    data.setData("text/plain", "a/b");
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(
        // Firefox fills a made event's clipboard from `dataType` and `data`, not from `clipboardData`.
        new ClipboardEvent("paste", {
          clipboardData: data,
          dataType: "text/plain",
          data: "a/b",
          bubbles: true,
          cancelable: true,
        } as ClipboardEventInit),
      );
    });
    expect(view.state.text).toBe("Intro. $a/b$ and $y + 1²$ here.");
  });
});

describe("<TypstEditor>: Word's ribbon", () => {
  /** The find bar (a `<search>`, whose role testing-library doesn't know yet). */
  const findBar = () => document.querySelector('[data-slot="find-bar"]') as HTMLElement;
  /** Presses a fixed toolbar's control, in its ⋮ menu where it didn't fit. */
  const press = async (title: string) => {
    const control = await tool(title);
    await clickIn(control.closest('[role="toolbar"]') as HTMLElement, control);
  };
  it("lays the toolbar out as Word's ribbon, the least used in its ⋮ menu where there is no room", async () => {
    await mount("Some text.", [htmlCompat, edu], 1400);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Home", "Insert", "View"]);
    /** The names of the row's controls and of its groups (Word's: Clipboard, Font, Paragraph). */
    const titles = () =>
      [
        ...fixedBar().querySelectorAll<HTMLElement>(
          '[data-slot="toolbar-row"] > [data-toolbar-group] button, [data-slot="toolbar-row"] > [data-toolbar-group] input',
        ),
      ].map((b) => nameOf(b));
    const groups = () =>
      [...fixedBar().querySelectorAll<HTMLElement>('[data-slot="toolbar-row"] > [data-toolbar-group]:not([hidden])')]
        .filter((g) => g.offsetWidth > 0)
        .map((g) => g.getAttribute("aria-label"));
    await frames();
    expect(groups()).toEqual(["Undo", "Clipboard", "Font", "Paragraph", "Styles", "Editing"]);
    expect(titles().slice(0, 6)).toEqual(["Undo", "Redo", "Paste", "Paste options", "Cut", "Copy"]);
    for (const t of [
      "Font",
      "Font size",
      "Increase font size",
      "Decrease font size",
      "Change case",
      "Bold",
      "Italic",
      "Underline",
      "Text colour",
      "Highlight colour",
      "Bulleted list",
      "Sort",
      "Align left",
      "Center",
      "Normal text",
      "Heading 1",
      "Search the document",
      "Replace",
    ])
      expect(titles()).toContain(t);
    await page.screenshot({ path: "screenshots/ribbon-home.png" });
    await showTab("Insert");
    expect(groups()).toEqual(["Insert", "Pages", "Tables and pictures", "Equations", "Components"]);
    for (const t of ["Insert", "Page break", "Line", "Table", "Link", "Equation", "Inline", "Questions", "Answers"])
      expect(titles()).toContain(t);
    await page.screenshot({ path: "screenshots/ribbon-insert.png" });
    await showTab("View");
    expect(titles()).toEqual(["Zoom", "100%", "Page width", "Print"]);
    await showTab("Home");
  });

  it("opens a menu in the ⋮ menu on the first press after another's pick, over the floating toolbar", async () => {
    // Narrow: the font's group, the colours in it, is in the ⋮ menu.
    const { view } = await mount("Some plain words here.\n\nSecond para.", [htmlCompat, edu], 320);
    view.focus();
    act(() => view.select({ anchor: 5, head: 10 }));
    await floating();
    const highlight = await tool("Highlight colour");
    const row = () => screen.getByRole("toolbar", { name: "More formatting" });
    expect(row().contains(highlight)).toBe(true);
    await clickIn(row(), highlight);
    await userEvent.click(within(screen.getByRole("listbox", { name: "Highlight colour" })).getAllByRole("option")[3]);
    await gone("listbox");
    expect(view.state.text).toContain("#highlight(");
    // The selection's toolbar is back (the keys went back to the document), under the ⋮ menu, not over it.
    await floating();
    const colour = named(row(), "Text colour")[0] as HTMLElement;
    await clickIn(row(), colour);
    await waitFor(() => !!screen.queryByRole("listbox", { name: "Text colour" }), 5000, "for the palette");
    await userEvent.keyboard("{Escape}");
  });

  it("moves the caret in the size field with the arrows, and on to the next control from its end", async () => {
    const { view } = await mount("Some text.", [htmlCompat, edu], 1400);
    view.focus();
    act(() => view.select({ anchor: 0, head: 4 }));
    const size = (await tool("Font size")) as HTMLInputElement;
    await userEvent.click(size);
    await userEvent.keyboard("{Control>}a{/Control}14{ArrowLeft}");
    // In the field: the caret moved, the value typed kept.
    expect(document.activeElement).toBe(size);
    expect(size.value).toBe("14");
    expect(size.selectionStart).toBe(1);
    await userEvent.keyboard("5{End}{ArrowRight}");
    // From its end, on to the next control (Increase font size).
    expect(document.activeElement).not.toBe(size);
    expect(nameOf(document.activeElement as HTMLElement)).toBe("Increase font size");
  });

  it("puts the least used groups of the ribbon in its ⋮ menu where there is no room", async () => {
    await mount("Some text.", [htmlCompat, edu], 700);
    await frames();
    const row = fixedBar().querySelector('[data-slot="toolbar-row"]') as HTMLElement;
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    // The font's group stays; the style gallery, used less and wide, goes.
    expect(named(row, "Bold")).toHaveLength(1);
    expect(named(row, "Normal text")).toHaveLength(0);
    expect((await tool("Normal text")).closest("[aria-label='More formatting']")).toBeTruthy();
  });

  it("gives a group's separator the room the ⋮ menu's measure counts for it (no flicker at a width)", async () => {
    // useFixedToolbar's `separatorWidth` (14): a group is that much wider with its separator than as the row's
    // first. Counted short, a group that leaves the row's start makes room for one that then doesn't fit.
    await mount("Some text.", [htmlCompat, edu], 1400);
    await frames();
    const separators = [
      ...fixedBar().querySelectorAll<HTMLElement>('[data-slot="toolbar-row"] [data-slot="separator"]'),
    ];
    expect(separators.length).toBeGreaterThan(2);
    for (const sep of separators) {
      const group = sep.parentElement as HTMLElement;
      const next = sep.nextElementSibling as HTMLElement;
      expect(next.getBoundingClientRect().left - group.getBoundingClientRect().left).toBeCloseTo(14, 0);
    }
  });

  it("finds text through marks with Ctrl+F, goes through the matches, and replaces them all with Ctrl+H", async () => {
    const { view } = await mount("Cats and #strong[cats], then CATS.");
    view.focus();
    act(() => view.select({ anchor: 0, head: 0 }));
    await userEvent.keyboard("{Control>}f{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: "Find in document" }), 5000, "for the find bar");
    const find = screen.getByRole("textbox", { name: "Find in document" });
    expect(document.activeElement).toBe(find);
    await userEvent.keyboard("cats");
    await waitFor(() => findBar().textContent?.includes("1 of 3") ?? false, 5000, "for the count");
    // Highlighted on the pages, the one it is on selected.
    await frames();
    expect(document.querySelectorAll(".typstream-find-match, .typstream-find-current").length).toBeGreaterThanOrEqual(
      3,
    );
    expect(view.state.text.slice(view.state.from, view.state.to)).toBe("Cats");
    await userEvent.keyboard("{Enter}");
    expect(view.state.text.slice(view.state.from, view.state.to)).toBe("cats");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(view.state.text.slice(view.state.from, view.state.to)).toBe("Cats");
    // Match case: one left.
    await userEvent.click(screen.getByRole("button", { name: "Match case" }));
    await waitFor(() => findBar().textContent?.includes("of 1") ?? false, 5000, "for one match");
    await userEvent.click(screen.getByRole("button", { name: "Match case" }));
    view.focus();
    await userEvent.keyboard("{Control>}h{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: "Replace with" }), 5000, "for the replace row");
    await userEvent.type(page.getByRole("textbox", { name: "Replace with" }), "dogs");
    await userEvent.click(screen.getByRole("button", { name: "Replace all" }));
    expect(view.state.text).toBe("dogs and #strong[dogs], then dogs.");
    // One step of the history; Escape leaves the bar for the document.
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector('[data-slot="find-bar"]')).toBeNull();
    expect(view.focused).toBe(true);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(view.state.text).toBe("Cats and #strong[cats], then CATS.");
  });

  it("gives a paragraph a style from the gallery or its menu, Title and Heading 6 included, and shows it there", async () => {
    // Wide enough for the style gallery in the row.
    const { view } = await mount("Fractions quiz\n\nSome text.", [htmlCompat, edu], 1400);
    view.focus();
    act(() => view.select({ anchor: 3, head: 3 }));
    /** Whether the gallery's tile of a style is pressed. */
    const pressed = (name: string) => named(fixedBar(), name)[0]?.getAttribute("aria-pressed") === "true";
    await waitFor(() => pressed("Normal text"), 5000, "for the style");
    await press("Title");
    expect(view.state.text).toBe("#title[Fractions quiz]\n\nSome text.");
    await waitFor(() => pressed("Title") && !pressed("Normal text"), 5000, "for Title");
    await laidOut(view);
    expect(view.errors).toEqual([]);
    await userEvent.keyboard("{Control>}{Alt>}6{/Alt}{/Control}");
    expect(view.state.text).toBe("====== Fractions quiz\n\nSome text.");
    await waitFor(() => !pressed("Title"), 5000, "for Heading 6");
    // Every style is in the gallery's menu, the paragraph's checked.
    await press("Styles");
    const h6 = await screen.findByRole("menuitemradio", { name: /^Heading 6/ });
    expect(h6.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(await screen.findByRole("menuitemradio", { name: /^Heading 5/ }));
    expect(view.state.text).toBe("===== Fractions quiz\n\nSome text.");
  });

  it("shows the size the pages have, steps it with − and + or the keys, and takes a size typed in", async () => {
    const { view } = await mount("Hello world.");
    view.focus();
    act(() => view.select({ anchor: 6, head: 11 }));
    const size = () => screen.getByRole("textbox", { name: "Font size" }) as HTMLInputElement;
    // Typst's own size, 11pt, where the source sets none.
    await waitFor(() => size().value === "11", 5000, "for 11");
    await userEvent.click(within(fixedBar()).getByRole("button", { name: "Increase font size" }));
    expect(view.state.text).toBe("Hello #text(size: 12pt)[world].");
    await userEvent.keyboard("{Control>}{Shift>}.{/Shift}{/Control}");
    expect(view.state.text).toBe("Hello #text(size: 13pt)[world].");
    await userEvent.keyboard("{Control>}{Shift>},{/Shift}{/Control}");
    expect(view.state.text).toBe("Hello #text(size: 12pt)[world].");
    await userEvent.click(size());
    // The sizes are listed under it; one typed in goes in on Enter, the keys back in the document.
    expect(screen.getByRole("menu", { name: "Font sizes" })).toBeTruthy();
    await userEvent.keyboard("{Control>}a{/Control}18{Enter}");
    expect(view.state.text).toBe("Hello #text(size: 18pt)[world].");
    expect(view.focused).toBe(true);
    await waitFor(() => size().value === "18", 5000, "for 18");
  });

  it("copies a passage's format with the paint format brush onto the word clicked, and clears it", async () => {
    const { view } = await mount("#strong[_Bold_] plain words here.");
    view.focus();
    act(() => view.select({ anchor: 10, head: 12 }));
    await userEvent.click(within(fixedBar()).getByRole("button", { name: "Paint format" }));
    await frames();
    expect(within(fixedBar()).getByRole("button", { name: "Paint format" }).getAttribute("aria-pressed")).toBe("true");
    const at = view.state.text.indexOf("words") + 2;
    await userEvent.click(view.element, { position: pointOf(view, at) });
    await waitFor(
      () => view.state.text.includes("*_words_*") || view.state.text.includes("#strong[_words_]"),
      5000,
      "for the format",
    );
    // Once: the brush is put down.
    await frames();
    expect(within(fixedBar()).getByRole("button", { name: "Paint format" }).getAttribute("aria-pressed")).toBe("false");
    // Ctrl+\ clears the word's formatting again.
    await userEvent.keyboard("{Control>}\\{/Control}");
    expect(view.state.text).toBe("#strong[_Bold_] plain words here.");
  });

  it("zooms the pages, wider than the editor scrolling sideways, and back to its width", async () => {
    const { view } = await mount("Some text.");
    const pageEl = () => view.element.querySelector(".typstream-page") as HTMLElement;
    const pane = paneBox(view);
    expect(pageEl().getBoundingClientRect().width).toBeLessThanOrEqual(pane.right - pane.left + 1);
    await press("Zoom");
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "200%" }));
    await frames();
    // A4 is 595.28pt: 1587 px at 200%.
    expect(pageEl().getBoundingClientRect().width).toBeCloseTo(595.28 * (4 / 3) * 2, 0);
    // Clicks still land where they are on the page.
    await userEvent.click(view.element, { position: pointOf(view, 3) });
    expect(view.state.selection.head).toBe(3);
    await press("Zoom");
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Fit" }));
    await frames();
    expect(pageEl().getBoundingClientRect().width).toBeLessThanOrEqual(pane.right - pane.left + 1);
  });

  it("reaches the ⋮ menu's controls with the keys, and leaves it with Escape", async () => {
    const { view } = await mount("First line.");
    view.focus();
    act(() => view.select({ anchor: 0, head: 5 }));
    await userEvent.keyboard("{Alt>}{F10}{/Alt}{End}");
    // The last control of the row is ⋮ (the app's switch is at the toolbar's end, after it).
    while ((document.activeElement as HTMLElement).getAttribute("aria-label") !== "More")
      await userEvent.keyboard("{ArrowLeft}");
    await userEvent.keyboard("{Enter}");
    const more = () => screen.queryByRole("toolbar", { name: "More formatting" });
    await waitFor(() => !!more()?.contains(document.activeElement), 5000, "for the focus in the ⋮ menu");
    const first = document.activeElement;
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).not.toBe(first);
    expect(more()?.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => !more(), 5000, "for the ⋮ menu to close");
    expect((document.activeElement as HTMLElement).getAttribute("aria-label")).toBe("More");
  });

  it("greys out text styling while a component is selected whole", async () => {
    const { view } = await mount('Salt is #ce("NaCl") here.');
    selectNode(view, '#ce("NaCl")');
    await frames();
    for (const title of ["Text colour", "Font", "Increase font size"])
      expect(((await tool(title)) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("textbox", { name: "Font size" }) as HTMLInputElement).disabled).toBe(true);
    act(() => view.select({ anchor: 2, head: 2 }));
    await frames();
    expect(((await tool("Text colour")) as HTMLButtonElement).disabled).toBe(false);
  });

  it("opens the link's field on Ctrl+K at a caret in a word, and links the word", async () => {
    const { view } = await mount("Read the guide today.");
    view.focus();
    act(() => view.select({ anchor: 11, head: 11 }));
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field");
    await userEvent.type(page.getByRole("textbox", { name: "Link to" }), "https://typst.app{Enter}");
    expect(view.state.text).toBe('Read the #link("https://typst.app")[guide] today.');
  });

  it("looks for the link's field on Ctrl+K in every tab's row before any ⋮ menu", async () => {
    const { view } = await mount("Read the guide today.");
    // Home has groups in its ⋮ menu at this width; Insert has the link in its row.
    expect(within(fixedBar()).queryByRole("button", { name: "More" })).toBeTruthy();
    await showTab("View");
    let opened = false;
    const watch = new MutationObserver(() => {
      opened ||= !!screen.queryByRole("toolbar", { name: "More formatting" });
    });
    watch.observe(document.body, { childList: true, subtree: true });
    try {
      view.focus();
      act(() => view.select({ anchor: 11, head: 11 }));
      await userEvent.keyboard("{Control>}k{/Control}");
      await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field");
    } finally {
      watch.disconnect();
    }
    expect(screen.getByRole("tab", { name: "Insert" }).getAttribute("aria-selected")).toBe("true");
    expect(opened).toBe(false);
  });

  it("opens the link's field on Ctrl+K from another tab's ⋮ menu in a narrow editor", async () => {
    const { view } = await mount("Read the guide today.", [htmlCompat, edu], 240);
    // The link's group is in the Insert tab's ⋮ menu at this width, not in its row.
    await showTab("Insert");
    expect(named(fixedBar(), "Link")).toHaveLength(0);
    await showTab("Home");
    view.focus();
    act(() => view.select({ anchor: 11, head: 11 }));
    await userEvent.keyboard("{Control>}k{/Control}");
    await waitFor(() => !!screen.queryByRole("textbox", { name: /Link to/ }), 5000, "for the field");
    expect(screen.getByRole("tab", { name: "Insert" }).getAttribute("aria-selected")).toBe("true");
    await userEvent.type(page.getByRole("textbox", { name: "Link to" }), "https://typst.app{Enter}");
    expect(view.state.text).toBe('Read the #link("https://typst.app")[guide] today.');
  });

  it("puts an image in the line at a caret in text, as a word processor does", async () => {
    const { view } = await mount("Before the picture, after it.", [htmlCompat, edu], 820, { onFilesChange: () => {} });
    view.focus();
    act(() => view.select({ anchor: 19, head: 19 }));
    await tool("Insert image");
    const input = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    const png = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
      (c) => c.charCodeAt(0),
    );
    await userEvent.upload(input, new File([png], "dot.png", { type: "image/png" }));
    await waitFor(() => view.state.text.includes("#image("), 5000, "for the image");
    expect(view.state.text).toBe('Before the picture,#image("images/dot.png") after it.');
  });

  it("offers an upload only to an app that keeps the files it adds", async () => {
    await mount("Intro.");
    await frames();
    expect(document.querySelector("[aria-label='Insert image']")).toBeNull();
    const more = within(fixedBar()).queryByRole("button", { name: "More" });
    if (more) await clickIn(fixedBar(), more);
    expect(document.querySelector("[aria-label='Insert image']")).toBeNull();
  });

  it("inserts an image uploaded from the computer as a file of the document, and tells the app", async () => {
    const added: Record<string, unknown>[] = [];
    const { view } = await mount("Intro.\n\n", [htmlCompat, edu], 820, { onFilesChange: (f) => added.push(f) });
    view.focus();
    act(() => view.select({ anchor: 8, head: 8 }));
    await tool("Insert image");
    const input = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    // A 1×1 PNG.
    const png = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
      (c) => c.charCodeAt(0),
    );
    await userEvent.upload(input, new File([png], "My Dot!.png", { type: "image/png" }));
    await waitFor(() => view.state.text.includes("#image("), 5000, "for the image");
    expect(view.state.text).toBe('Intro.\n\n#image("images/My-Dot.png")');
    expect(Object.keys(added.at(-1) ?? {})).toEqual(["images/My-Dot.png"]);
    await laidOut(view);
    await waitFor(() => view.laidOut, 10_000, "for the pages");
    expect(view.errors).toEqual([]);
  });
});

describe("the look an app gives the toolbar", () => {
  /** The fixed toolbar's controls, by their labels, in order. */
  const labels = () =>
    [
      ...fixedBar().querySelectorAll<HTMLElement>(
        '[data-slot="toolbar-row"] > [data-toolbar-group] button[aria-label]',
      ),
    ].map((b) => b.getAttribute("aria-label") as string);

  it("shows the controls an app composes, in its groups and order", async () => {
    const { view } = await mount("Some text.", [htmlCompat, edu], 1400, {
      toolbar: (
        <>
          <ToolbarGroup name="marks">
            <MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" />
            <MarkButton mark="emph" label="Italic" icon="italic" shortcut="Mod-i" />
            <MarkButton mark="underline" label="Underline" icon="underline" shortcut="Mod-u" />
          </ToolbarGroup>
          <ToolbarGroup name="tools">
            <UndoButton />
            <RedoButton />
          </ToolbarGroup>
          <ToolbarGroup name="insert">
            <ItemButton item="link" />
            {/* No plugin has it: nothing. */}
            <ItemButton item="nothing-of-that-name" />
          </ToolbarGroup>
        </>
      ),
    });
    await frames();
    expect(view.layout).not.toBeNull();
    expect(labels()).toEqual(["Bold", "Italic", "Underline", "Undo", "Redo", "Link"]);
    expect(fixedBar().querySelectorAll('[data-slot="toolbar-row"] > [data-toolbar-group]').length).toBe(3);
    // The first group has no separator before it, the others one.
    expect(fixedBar().querySelectorAll('[data-slot="toolbar-row"] [data-slot="separator"]').length).toBe(2);
  });

  it("adds an app's own button in a group of its own, and its controls at the toolbar's end", async () => {
    let saved = 0;
    const { view } = await mount("Some text.", [htmlCompat, edu], 1400, {
      toolbar: (
        <>
          <FixedToolbarButtons />
          <ToolbarGroup name="acme" priority={20}>
            <CommandButton command={insertBlock("Signed")} label="Signature" icon="pen-line" />
          </ToolbarGroup>
          <ToolbarEnd>
            <button type="button" onClick={() => saved++}>
              Save
            </button>
          </ToolbarEnd>
        </>
      ),
    });
    await frames();
    // Word's ribbon from the default buttons, the app's group after them.
    expect(labels().slice(0, 3)).toEqual(["Undo", "Redo", "Paste"]);
    expect(labels()).toContain("Signature");
    act(() => view.select({ anchor: 10, head: 10 }));
    view.focus();
    await userEvent.click(within(fixedBar()).getByRole("button", { name: "Signature" }));
    expect(view.state.text).toContain("Signed");
    // At the end, by the tabs: never in the ⋮ menu.
    const save = within(document.querySelector('[data-slot="toolbar-end"]') as HTMLElement).getByRole("button", {
      name: "Save",
    });
    await userEvent.click(save);
    expect(saved).toBe(1);
  });

  it("takes the dark palette from the app's theme class, whatever the system's", async () => {
    // shadcn's theme: the app's colours, its dark ones under a `.dark` element (next-themes' class).
    const bar = () => getComputedStyle(fixedBar()).backgroundColor;
    await mount("Some text.");
    await frames();
    const light = bar();
    document.documentElement.classList.add("dark");
    try {
      expect(bar()).not.toBe(light);
    } finally {
      document.documentElement.classList.remove("dark");
    }
    expect(bar()).toBe(light);
  });
});

describe("images uploaded to the app's storage", () => {
  // A 1×1 PNG.
  const png = () =>
    Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
      (c) => c.charCodeAt(0),
    );
  /** An upload the test settles: the files given to it, and its resolve and reject. */
  const pending = () => {
    const files: File[] = [];
    const settle: { resolve: (url: string) => void; reject: (e: Error) => void }[] = [];
    const uploadImage = (file: File) =>
      new Promise<string>((resolve, reject) => {
        files.push(file);
        settle.push({ resolve, reject });
      });
    return { files, settle, uploadImage };
  };
  /** A photo-sized picture (480×300), drawn. */
  const picture = async (name: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 300;
    const g = canvas.getContext("2d") as CanvasRenderingContext2D;
    g.fillStyle = "#4a90d9";
    g.fillRect(0, 0, 480, 300);
    g.fillStyle = "#f5d76e";
    g.beginPath();
    g.arc(360, 80, 40, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#3c8d40";
    g.fillRect(0, 210, 480, 90);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b as Blob), "image/png"));
    return new File([blob], name, { type: "image/png" });
  };
  const pick = async (name = "dot.png", file?: File) => {
    await tool("Insert image");
    const input = document.querySelector<HTMLInputElement>("input[type=file]") as HTMLInputElement;
    await userEvent.upload(input, file ?? new File([png()], name, { type: "image/png" }));
  };

  it("shows the image at once under a veil, then names its URL, in the history too", async () => {
    const up = pending();
    const counts: number[] = [];
    const { view, changes } = await mount("Intro.\n\n", [htmlCompat, edu], 820, {
      uploadImage: up.uploadImage,
      onUploadingChange: (n) => counts.push(n),
    });
    view.focus();
    act(() => view.select({ anchor: 8, head: 8 }));
    await pick("dot.png", await picture("dot.png"));
    await waitFor(() => view.state.text.includes("#image("), 5000, "for the image");
    // In the document from the file, under a temporary path, while the upload runs.
    expect(view.state.text).toBe('Intro.\n\n#image("images/dot.png")');
    expect(up.files.map((f) => f.name)).toEqual(["dot.png"]);
    await waitFor(() => !!document.querySelector('[data-slot="upload-veil"]'), 10_000, "for the veil");
    const veil = document.querySelector('[data-slot="upload-veil"]') as HTMLElement;
    expect(veil.textContent).toContain("Uploading");
    // Over the image, as big as it is.
    await waitFor(() => view.laidOut, 10_000, "for the pages");
    await frames();
    const call = view.state.text.indexOf("#image(");
    const image = view.boxesOf(call, view.state.text.length)[0] as DOMRect;
    const veilBox = veil.getBoundingClientRect();
    expect(image.width).toBeGreaterThan(100);
    expect(Math.abs(veilBox.left - image.left)).toBeLessThan(1);
    expect(Math.abs(veilBox.width - image.width)).toBeLessThan(1);
    expect(Math.abs(veilBox.height - image.height)).toBeLessThan(1);
    await page.screenshot({ path: "screenshots/uploading.png" });
    expect(counts).toEqual([1]);
    expect(document.querySelector('[data-slot="upload-status"]')?.textContent).toBe("Uploading dot.png…");
    // Typing goes on meanwhile.
    act(() => view.select({ anchor: 6, head: 6 }));
    await userEvent.keyboard(" More.");
    act(() => (up.settle[0] as { resolve: (url: string) => void }).resolve("https://cdn.example.org/a/dot.png"));
    await waitFor(() => view.state.text.includes("https://"), 5000, "for the URL");
    expect(view.state.text).toBe('Intro. More.\n\n#image("https://cdn.example.org/a/dot.png")');
    expect(changes.at(-1)).toBe(view.state.text);
    await waitFor(() => !document.querySelector('[data-slot="upload-veil"]'), 5000, "for the veil to go");
    expect(counts).toEqual([1, 0]);
    expect(document.querySelector('[data-slot="upload-status"]')?.textContent).toBe("dot.png uploaded");
    // The document has the file under its URL: no resolver, nothing fetched, no error.
    await waitFor(() => view.laidOut, 10_000, "for the pages");
    expect(view.errors).toEqual([]);
    // Undo and redo never bring the temporary path back.
    const seen: string[] = [];
    while (view.undo()) seen.push(view.state.text);
    while (view.redo()) seen.push(view.state.text);
    expect(seen.some((t) => t.includes("images/dot.png"))).toBe(false);
    expect(view.state.text).toBe('Intro. More.\n\n#image("https://cdn.example.org/a/dot.png")');
  });

  it("takes the image out again when the upload fails, and says why", async () => {
    const up = pending();
    const { view } = await mount("Intro.\n\n", [htmlCompat, edu], 820, { uploadImage: up.uploadImage });
    view.focus();
    act(() => view.select({ anchor: 8, head: 8 }));
    await pick("big.png");
    await waitFor(() => up.settle.length === 1, 5000, "for the upload");
    // A tiny picture (1×1) still gets a veil a spinner fits in.
    await waitFor(() => !!document.querySelector('[data-slot="upload-veil"]'), 10_000, "for the veil");
    expect(
      (document.querySelector('[data-slot="upload-veil"]') as HTMLElement).getBoundingClientRect().width,
    ).toBeGreaterThanOrEqual(27);
    act(() => (up.settle[0] as { reject: (e: Error) => void }).reject(new Error("the bucket is full")));
    await waitFor(() => !view.state.text.includes("#image("), 5000, "for the image to go");
    expect(view.state.text.trim()).toBe("Intro.");
    await waitFor(() => !!screen.queryByRole("alert"), 5000, "for the message");
    expect(screen.getByRole("alert").textContent).toContain("Couldn't upload big.png: the bucket is full");
    await page.screenshot({ path: "screenshots/upload-failed.png" });
    expect(document.querySelector('[data-slot="upload-veil"]')).toBeNull();
    // Nothing to undo back to a picture that never got anywhere.
    while (view.undo()) expect(view.state.text).not.toContain("images/big.png");
    await userEvent.click(page.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uploads an image pasted or dropped on the pages", async () => {
    const up = pending();
    const { view } = await mount("First paragraph.\n\nSecond paragraph.", [htmlCompat, edu], 820, {
      uploadImage: up.uploadImage,
    });
    view.focus();
    act(() => view.select({ anchor: 16, head: 16 }));
    const data = new DataTransfer();
    data.items.add(new File([png()], "shot.png", { type: "image/png" }));
    const input = view.element.querySelector(".typstream-editor-input") as HTMLElement;
    // Firefox empties the data of a paste made in script: the event carries it as a real one does.
    const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: data });
    input.dispatchEvent(paste);
    await waitFor(() => view.state.text.includes("#image("), 5000, "for the pasted image");
    expect(view.state.text).toBe('First paragraph.#image("images/shot.png")\n\nSecond paragraph.');
    act(() => (up.settle[0] as { resolve: (url: string) => void }).resolve("https://cdn.example.org/shot.png"));
    await waitFor(() => view.state.text.includes("https://"), 5000, "for its URL");
    await waitFor(() => view.laidOut, 10_000, "for the pages");
    // Dropped on "Second": in front of the word.
    const second = view.state.text.indexOf("Second");
    const at = view.layoutOffset(second);
    const glyph = view.layout?.glyphs.find((g) => g.from === at) as NonNullable<EditorView["layout"]>["glyphs"][0];
    const box = view.toClient({ page: glyph.page, x: glyph.x + 0.5, y: glyph.y - 4, width: 1, height: 1 }) as DOMRect;
    const dropped = new DataTransfer();
    dropped.items.add(new File([png()], "drop.png", { type: "image/png" }));
    const target = document.elementFromPoint(box.left, box.top) as HTMLElement;
    for (const type of ["dragover", "drop"])
      target.dispatchEvent(
        new DragEvent(type, {
          dataTransfer: dropped,
          clientX: box.left,
          clientY: box.top,
          bubbles: true,
          cancelable: true,
        }),
      );
    await waitFor(() => view.state.text.includes("images/drop.png"), 5000, "for the dropped image");
    expect(view.state.text).toBe(
      'First paragraph.#image("https://cdn.example.org/shot.png")\n\n#image("images/drop.png")Second paragraph.',
    );
  });
});
