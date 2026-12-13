/// <reference lib="dom" />
// The headless layer on the real engine worker in Chromium, Firefox and WebKit, under a bare UI of
// plain buttons and fields (no CSS, no shadcn): what an app without typstream's registry builds. The
// registry's UI, installed as an app has it, is tested in examples/nextjs-ai-sdk/__tests__/browser.

import { act, cleanup, render, screen } from "@testing-library/react";
import type { TypstreamPlugin } from "@typstream/core";
import { edu } from "@typstream/edu";
import { createEngine, type Engine, fromWorker } from "@typstream/engine";
import { htmlCompat } from "@typstream/html-compat";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import {
  canRun,
  EditorPages,
  type EditorView,
  type TypstEditorController,
  type TypstEditorOptions,
  useComponentBar,
  useEditorFrame,
  useFindBar,
  useFixedToolbar,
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

/** A toolbar of plain buttons: the plugins' toggles and buttons by their labels, and Undo. */
const Toolbar = ({ editor }: { editor: TypstEditorController }) => {
  const t = useFixedToolbar(editor);
  const view = editor.view as EditorView;
  return (
    <div {...t.toolbarProps} style={{ display: "flex" }}>
      <div ref={t.rowRef} style={{ display: "flex", overflow: "hidden", flex: 1 }}>
        {t.shown.map((g) => (
          <span key={g.key} {...t.groupProps(g.key)} style={{ display: "flex", flex: "none" }}>
            {g.controls.map((c) =>
              c.item && !c.item.items && !c.item.picker && !c.item.prompt ? (
                <button
                  key={c.key}
                  type="button"
                  aria-label={c.item.label}
                  aria-pressed={c.item.active?.(view.state, view.schema) ?? undefined}
                  disabled={!canRun(view, c.item)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (c.item?.run) view.run(c.item.run);
                  }}
                >
                  {c.item.label}
                </button>
              ) : c.key === "undo" ? (
                <button key="undo" type="button" disabled={!view.history.canUndo} onClick={() => view.undo()}>
                  Undo
                </button>
              ) : null,
            )}
          </span>
        ))}
      </div>
      {t.overflow.length > 0 && <span data-testid="overflow">{t.overflow.map((g) => g.key).join(" ")}</span>}
    </div>
  );
};

const Find = ({ editor }: { editor: TypstEditorController }) => {
  const f = useFindBar(editor, editor.find as NonNullable<TypstEditorController["find"]>);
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

const Bar = ({ view }: { view: EditorView }) => {
  useEditorFrame(view);
  const b = useComponentBar(view);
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

let latest: TypstEditorController | null = null;

const Editor = (props: TypstEditorOptions & { width?: number }) => {
  const editor = useTypstEditor(props);
  latest = editor;
  return (
    <div {...editor.rootProps} style={{ width: props.width ?? 820 }}>
      {editor.view && <Toolbar editor={editor} />}
      <EditorPages editor={editor} />
      {editor.find && <Find key={editor.find.opened} editor={editor} />}
      {editor.view && <Bar view={editor.view} />}
    </div>
  );
};

const mount = async (
  source: string,
  plugins: TypstreamPlugin[] = [htmlCompat, edu],
  extra: Partial<TypstEditorOptions & { width: number }> = {},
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

  it("puts what doesn't fit a narrow toolbar in its overflow, least used first", async () => {
    await mount("Some text.", [htmlCompat, edu], { width: 360 });
    await waitFor(() => !!screen.queryByTestId("overflow"), 5000, "for the overflow");
    const hidden = (screen.getByTestId("overflow").textContent ?? "").split(" ");
    expect(hidden).toContain("script");
    expect(hidden).not.toContain("add");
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
