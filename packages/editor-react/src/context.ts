// The editor in React's context: `<TypstEditorProvider editor={useTypstEditor(…)}>` around the pages
// and the UI, and every piece of the UI reads it (`useEditorRef`, `useEditorView`), as Plate's
// `<Plate editor>` does. `useEditorSelector` re-renders a piece only when what it shows changes, so a
// key doesn't render the whole toolbar again.

import type { EditorView } from "@typstream/editor-core";
import { createContext, createElement, type ReactNode, useContext, useEffect, useReducer, useRef } from "react";
import type { TypstEditorController } from "./editor";

const EditorContext = createContext<TypstEditorController | null>(null);

/** Props of {@link TypstEditorProvider}. @beta */
export interface TypstEditorProviderProps {
  /** The editor, from `useTypstEditor`. */
  editor: TypstEditorController;
  /** The pages and the UI around them. */
  children?: ReactNode;
}

/**
 * Gives the editor to the UI inside it: the pages (`<EditorPages>`), toolbars, menus and bars, which
 * read it with `useEditorRef` and the hooks.
 * @beta
 */
export const TypstEditorProvider = ({ editor, children }: TypstEditorProviderProps) =>
  createElement(EditorContext.Provider, { value: editor }, children);

/**
 * The editor from the nearest `<TypstEditorProvider>`: its view once mounted, its tools (find, zoom,
 * print, paint format, uploads, switches). Throws outside one.
 * @beta
 */
export const useEditorRef = (): TypstEditorController => {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditorRef: no <TypstEditorProvider> around this component");
  return editor;
};

/** The editor's view, `null` until it is mounted (the document is opening). @beta */
export const useEditorView = (): EditorView | null => useEditorRef().view;

/**
 * The editor's view, for a hook that needs it: a piece that uses one renders inside `<EditorReady>`
 * (or checks `useEditorView()` first).
 */
export const useReadyView = (): EditorView => {
  const view = useEditorView();
  if (!view) throw new Error("the editor isn't mounted yet: render this inside <EditorReady>");
  return view;
};

/** Props of {@link EditorReady}. @beta */
export interface EditorReadyProps {
  /** What reads the view: shown once the editor is mounted. */
  children?: ReactNode;
  /** Shown while the document is opening (a toolbar's empty bar, a spinner). */
  fallback?: ReactNode;
}

/**
 * Its children once the editor is mounted (its view exists), `fallback` until then: what reads the
 * view (toolbars, menus, bars) goes inside.
 * @beta
 */
export const EditorReady = ({ children, fallback = null }: EditorReadyProps): ReactNode =>
  useEditorView() ? children : fallback;

/** Whether two plain objects or arrays have the same entries (`Object.is` each). @beta */
export const shallowEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
};

/**
 * What `selector` reads from the view (the selection, whether a mark is on, the history), the
 * component rendering again only when it changes (`equal`, default `Object.is`; `shallowEqual` for an
 * object), checked at most once a frame after the view changes. Inside `<EditorReady>`.
 * @beta
 */
export const useEditorSelector = <T>(
  selector: (view: EditorView) => T,
  equal: (a: T, b: T) => boolean = Object.is,
): T => {
  const view = useReadyView();
  const value = selector(view);
  const latest = useRef({ selector, equal, value });
  latest.current = { selector, equal, value };
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      const { selector, equal, value } = latest.current;
      if (!equal(value, selector(view))) rerender();
    };
    // A change between this render and the subscription.
    check();
    const off = view.subscribe(() => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        check();
      });
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [view]);
  return value;
};
