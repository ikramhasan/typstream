/// <reference lib="dom" />
// The headless layer on the real engine worker in Chromium, Firefox and WebKit, under a bare UI of
// plain buttons and fields (no CSS, no shadcn): what an app without typstream's registry builds. The
// registry's UI, installed as an app has it, is tested in examples/nextjs-ai-sdk/__tests__/browser.

import { act, cleanup, render, screen } from "@testing-library/react";
import type { TypstreamPlugin } from "@typstream/core";
import { edu } from "@typstream/edu";
import { createEngine, type Engine, fromWorker } from "@typstream/engine";
import { htmlCompat } from "@typstream/html-compat";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import {
  EditorPages,
  EditorReady,
  type EditorView,
  ToolbarScope,
  type TypstEditorController,
  type TypstEditorOptions,
  TypstEditorProvider,
  useComponentBar,
  useEditorRef,
  useFindBar,
  useFixedToolbar,
  useHistoryButton,
  useMarkToolbarButton,
  useToolbarGroup,
  useToolbarItem,
  useTypstEditor,
} from "../../src/index";

const spawn = () =>
  fromWorker(() => new Worker(new URL("../../../engine/src/worker.ts", import.meta.url), { type: "module" }));

const engines: Engine[] = [];
afterEach(() => {
  cleanup();
  for (const e of engines.splice(0)) e.dispose();
});

const waitFor = async (check: () => boolean, ms = 10_000, what = "") => {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > ms) throw new Error(`timed out waiting ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};

/** A group of the toolbar: in the row while it fits, its element kept (hidden) when it doesn't. */
const Group = ({ name, children }: { name: string; children: ReactNode }) => {
  const g = useToolbarGroup(name);
  if (!g.render) return null;
  return (
    <span {...g.props} style={g.props.hidden ? undefined : { display: "flex", flex: "none" }}>
      {g.show && children}
    </span>
  );
};

const keep = (e: { preventDefault(): void }) => e.preventDefault();

const Mark = ({ mark, label }: { mark: string; label: string }) => {
  const b = useMarkToolbarButton(mark);
  return (
    <button type="button" aria-pressed={b.pressed} disabled={b.disabled} onMouseDown={keep} onClick={b.onClick}>
      {label}
    </button>
  );
};

const Undo = () => {
  const b = useHistoryButton("undo");
  return (
    <button type="button" disabled={b.disabled} onMouseDown={keep} onClick={b.onClick}>
      Undo
    </button>
  );
};

/** A plugin's item by key, as a plain button (its menu's first entry for a menu). */
const Item = ({ name }: { name: string }) => {
  const i = useToolbarItem(name);
  if (!i.item) return null;
  return (
    <button type="button" disabled={i.disabled} onMouseDown={keep} onClick={() => i.run()}>
      {i.item.label}
    </button>
  );
};

/** A toolbar of plain buttons, composed: what doesn't fit is listed by name. `twin`: a second group named marks. */
const Toolbar = ({ twin = false }: { twin?: boolean }) => {
  const t = useFixedToolbar();
  return (
    <div {...t.toolbarProps} style={{ display: "flex" }}>
      <ToolbarScope.Provider value={t.rowScope}>
        <div ref={t.rowRef} style={{ display: "flex", overflow: "hidden", flex: 1 }}>
          <Group name="tools">
            <Undo />
          </Group>
          <Group name="marks">
            <Mark mark="strong" label="Bold" />
            <Mark mark="emph" label="Italic" />
          </Group>
          <Group name="indent">
            <Item name="outdent" />
            <Item name="indent" />
          </Group>
          <Group name="script">
            <Mark mark="strike" label="Strikethrough" />
            <Mark mark="sub" label="Subscript" />
            <Mark mark="super" label="Superscript" />
          </Group>
          {twin && (
            <Group name="marks">
              {/* Narrower than the first: counted at its width alone, the two would seem to fit. */}
              <Mark mark="underline" label="U" />
            </Group>
          )}
        </div>
      </ToolbarScope.Provider>
      {t.overflow.length > 0 && <span data-testid="overflow">{t.overflow.join(" ")}</span>}
    </div>
  );
};

const Find = () => {
  const f = useFindBar();
  return (
    <search>
      <input ref={f.fieldRef} aria-label="Find" value={f.query} onChange={(e) => f.setQuery(e.target.value)} />
      <output>{f.count}</output>
      <button type="button" onClick={f.close}>
        Close
      </button>
    </search>
  );
};

const Bar = () => {
  const b = useComponentBar();
  if (!b.component) return null;
  return (
    <div ref={b.ref} role="toolbar" aria-label={b.label} style={b.style}>
      {b.label}
      <button type="button" onClick={b.remove}>
        Delete
      </button>
    </div>
  );
};

const FindIfOpen = () => {
  const editor = useEditorRef();
  return editor.find ? <Find key={editor.find.opened} /> : null;
};

let latest: TypstEditorController | null = null;

const Editor = (props: TypstEditorOptions & { width?: number; twin?: boolean }) => {
  const editor = useTypstEditor(props);
  latest = editor;
  return (
    <TypstEditorProvider editor={editor}>
      <div {...editor.rootProps} style={{ width: props.width ?? 820 }}>
        <EditorReady>
          <Toolbar twin={props.twin} />
        </EditorReady>
        <EditorPages />
        <EditorReady>
          <FindIfOpen />
          <Bar />
        </EditorReady>
      </div>
    </TypstEditorProvider>
  );
};

const mount = async (
  source: string,
  plugins: TypstreamPlugin[] = [htmlCompat, edu],
  extra: Partial<TypstEditorOptions & { width: number; twin: boolean }> = {},
) => {
  const engine = createEngine({ spawn: spawn() });
  engines.push(engine);
  const changes: string[] = [];
  const App = () => {
    const [text, setText] = useState(source);
    return (
      <Editor
        source={text}
        engine={engine}
        plugins={plugins}
        layout="fit-width"
        onChange={(s) => {
          changes.push(s);
          setText(s);
        }}
        {...extra}
      />
    );
  };
  render(<App />);
  await waitFor(() => !!latest?.view?.layout, 30_000, "for the layout");
  return { editor: () => latest as TypstEditorController, view: latest?.view as EditorView, changes };
};

describe("the headless editor under a bare UI", () => {
  it("opens the document on the pages and runs a plugin's item from a plain button", async () => {
    const { view, changes } = await mount("= Fractions\n\nAdd the fractions below.");
    await waitFor(() => document.querySelectorAll(".typstream-page canvas").length === 1, 10_000, "for the canvas");
    act(() => view.select({ anchor: 13, head: 16 }));
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(view.state.text).toBe("= Fractions\n\n*Add* the fractions below.");
    expect(changes.at(-1)).toBe(view.state.text);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(view.state.text).toBe("= Fractions\n\nAdd the fractions below.");
  });

  it("puts the groups a narrow toolbar has no room for in its overflow, least used first", async () => {
    await mount("Some text.", [htmlCompat, edu], { width: 300 });
    await waitFor(() => !!screen.queryByTestId("overflow"), 5000, "for the overflow");
    const hidden = (screen.getByTestId("overflow").textContent ?? "").split(" ");
    expect(hidden).toContain("script");
    expect(hidden).not.toContain("marks");
    // A hidden group's buttons are gone from the row, its element kept in its place.
    expect(screen.queryByRole("button", { name: "Superscript" })).toBeNull();
    expect(document.querySelector('[data-toolbar-group="script"]')?.hasAttribute("hidden")).toBe(true);
  });

  it("counts two groups of one name (a plugin's items in the layout's group) as one, never clipping the row", async () => {
    await mount("Some text.", [htmlCompat, edu], { twin: true });
    const root = document.querySelector("[data-typst-editor]") as HTMLElement;
    const row = document.querySelector("[data-toolbar-group]")?.parentElement as HTMLElement;
    expect(document.querySelectorAll('[data-toolbar-group="marks"]').length).toBe(2);
    for (let width = 600; width >= 120; width -= 20) {
      root.style.width = `${width}px`;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 30));
      const overflow = screen.queryByTestId("overflow")?.textContent ?? "";
      if (row.scrollWidth > row.clientWidth + 1)
        expect(overflow, `clipped at ${width}px with nothing in the overflow`).not.toBe("");
      // Both or neither.
      const hidden = [...document.querySelectorAll('[data-toolbar-group="marks"]')].map((g) =>
        g.hasAttribute("hidden"),
      );
      expect(new Set(hidden).size).toBe(1);
    }
  });

  it("opens find on Ctrl+F and counts the matches the pages highlight", async () => {
    const { view, editor } = await mount("Cats and cats, then CATS.");
    view.focus();
    await userEvent.keyboard("{Control>}f{/Control}");
    await waitFor(() => !!editor().find, 5000, "for the find bar");
    await waitFor(
      () => document.activeElement === screen.getByRole("textbox", { name: "Find" }),
      5000,
      "for its field",
    );
    await userEvent.keyboard("cats");
    await waitFor(() => screen.getByRole("status").textContent === "1 of 3", 5000, "for the count");
    await waitFor(() => document.querySelectorAll(".typstream-find-match, .typstream-find-current").length >= 3);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(editor().find).toBeNull();
    expect(view.focused).toBe(true);
  });

  it("zooms the pages through the data attributes editor-core styles", async () => {
    const { view, editor } = await mount("Some text.");
    const page = () => view.element.querySelector(".typstream-page") as HTMLElement;
    const fit = page().getBoundingClientRect().width;
    act(() => editor().setZoom(2));
    await waitFor(() => view.element.getAttribute("data-typstream-zoom") === "2", 5000, "for the zoom");
    await waitFor(() => Math.abs(page().getBoundingClientRect().width - 595.28 * (4 / 3) * 2) < 1, 5000, "for 200%");
    act(() => editor().setZoom("fit"));
    await waitFor(() => Math.abs(page().getBoundingClientRect().width - fit) < 1, 5000, "for Fit");
  });

  it("shows a component's bar by it, and deletes it from there", async () => {
    const { view } = await mount('Salt is #ce("NaCl") here.');
    const from = view.state.text.indexOf("#ce");
    act(() => view.select({ anchor: from, head: from + '#ce("NaCl")'.length, node: true }));
    view.focus();
    await waitFor(() => !!screen.queryByRole("toolbar", { name: "Chemical formula" }), 5000, "for the bar");
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(view.state.text).toBe("Salt is  here.");
  });
});
