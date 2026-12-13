// <EditorPages>: where the editor's pages go. The only markup the headless layer has: the pages
// themselves are the page view's (canvases), and the caret, selection and outlines editor-core's.

import { type CSSProperties, useLayoutEffect } from "react";
import type { TypstEditorController } from "./editor";

/** Props of {@link EditorPages}. @beta */
export interface EditorPagesProps {
  /** The editor whose pages these are. */
  editor: TypstEditorController;
  /** Class of the pages' container. */
  className?: string;
  /** Style of the pages' container. */
  style?: CSSProperties;
}

/**
 * The editor's pages: a container the editor mounts its page view in. The zoom scales them (past the
 * container's width they scroll sideways), and the paint format brush is the pointer over them while
 * it is picked up.
 * @beta
 */
export const EditorPages = ({ editor, className, style }: EditorPagesProps) => {
  const { view, zoom, paint } = editor;
  // On the editor's element, which editor-core's stylesheet styles (`data-typstream-zoom`, `data-typstream-painting`).
  useLayoutEffect(() => {
    const el = view?.element;
    if (!el) return;
    if (zoom === 1) el.removeAttribute("data-typstream-zoom");
    else el.setAttribute("data-typstream-zoom", String(zoom));
    el.toggleAttribute("data-typstream-painting", !!paint);
  }, [view, zoom, paint]);
  return (
    <div
      ref={editor.pagesRef}
      className={className}
      data-typst-editor-pages=""
      style={{
        minWidth: 0,
        // The pages' zoom: a factor of their size (the page view's `--typstream-zoom`), or their width the editor's.
        ...(zoom === 1 ? {} : { "--typstream-zoom": zoom === "fit" ? 1 : zoom }),
        ...(typeof zoom === "number" && zoom !== 1 ? { overflowX: "auto" } : {}),
        ...style,
      }}
    />
  );
};
