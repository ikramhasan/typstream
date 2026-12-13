"use client";

// <TypstEditor>: a Typst document edited on its own pages, with the toolbars, menus, bars and forms
// around them. The editing is @typstream/editor-react's (`useTypstEditor`); this file and the ones it
// imports are yours, installed from typstream's registry: change anything. `npx shadcn add
// https://typstream.vercel.app/r/typst-editor.json` again brings typstream's changes (diff them first).

import {
  EditorPages,
  type EditorView,
  type EngineDocument,
  paneOf,
  type ToolbarLayout,
  type TypstEditorController,
  type TypstEditorOptions,
  useEditorFrame,
  useTypstEditor,
} from "@typstream/editor-react";
import { cn } from "cn";
import { type CSSProperties, memo, type ReactNode, type Ref, useCallback, useImperativeHandle } from "react";
import { ComponentBar } from "@/components/typst-editor/component-bar";
import { EditorPane } from "@/components/typst-editor/editor-ui";
import { EquationPanel } from "@/components/typst-editor/equation-panel";
import { FindBar } from "@/components/typst-editor/find-bar";
import { FixedToolbar } from "@/components/typst-editor/fixed-toolbar";
import { FloatingToolbar } from "@/components/typst-editor/floating-toolbar";
import { UploadVeils } from "@/components/typst-editor/image-menu";
import { SlashMenu } from "@/components/typst-editor/insert-menu";
import { TooltipProvider } from "@/components/ui/tooltip";

export interface TypstEditorProps extends TypstEditorOptions {
  /** Show the fixed toolbar (default true). */
  toolbar?: boolean;
  /** Which controls the fixed toolbar shows, in which groups and order. Default: Google Docs' layout. */
  toolbarItems?: ToolbarLayout | ((defaults: ToolbarLayout) => ToolbarLayout);
  /** Show the floating toolbar over a selection (default true). */
  floatingToolbar?: boolean;
  /** At the fixed toolbar's end: the app's own buttons (Done, Save). */
  toolbarEnd?: ReactNode;
  /** At the floating toolbar's start (an "Ask AI" button), given the editor. */
  floatingStart?: (view: EditorView) => ReactNode;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<TypstEditorHandle>;
}

/** What a ref to {@link TypstEditor} holds. */
export interface TypstEditorHandle {
  /** The editor (commands, selection, history), once mounted. */
  readonly view: EditorView | null;
  /** The engine document the editor compiles. */
  readonly document: EngineDocument | null;
  /** Focuses the document. */
  focus(): void;
}

/** What floats over the pages, following the view on its own (the root doesn't render again on every key). */
const Chrome = memo(function Chrome({
  editor,
  view,
  floatingToolbar,
  floatingStart,
}: {
  editor: TypstEditorController;
  view: EditorView;
  floatingToolbar: boolean;
  floatingStart?: (view: EditorView) => ReactNode;
}) {
  useEditorFrame(view);
  return (
    <>
      <UploadVeils editor={editor} />
      <FindBar editor={editor} />
      {!editor.readOnly && (
        <>
          {/* Before the floating toolbar, which keeps clear of it. */}
          <ComponentBar view={view} />
          {floatingToolbar && <FloatingToolbar view={view} start={floatingStart?.(view)} />}
          <EquationPanel view={view} />
          <SlashMenu editor={editor} />
        </>
      )}
    </>
  );
});

/** The typstream editor: `source` shown as its pages and edited on them. */
export function TypstEditor({
  toolbar = true,
  toolbarItems,
  floatingToolbar = true,
  toolbarEnd,
  floatingStart,
  className,
  style,
  ref,
  ...options
}: TypstEditorProps) {
  const editor = useTypstEditor(options);
  const { view } = editor;
  useImperativeHandle(ref, () => ({ view, document: editor.document, focus: () => view?.focus() }), [
    view,
    editor.document,
  ]);
  // Menus, popovers and forms stay inside the editor's pane, however narrow it is.
  const pane = useCallback(() => (view ? paneOf(view) : null), [view]);
  return (
    <TooltipProvider>
      <EditorPane.Provider value={pane}>
        <div
          className={cn("relative flex min-w-0 flex-col text-sm text-foreground", className)}
          style={style}
          {...editor.rootProps}
        >
          {toolbar && !editor.readOnly && <FixedToolbar editor={editor} layout={toolbarItems} end={toolbarEnd} />}
          <EditorPages editor={editor} />
          {editor.error && (
            <p className="mt-1.5 text-xs text-muted-foreground" role="alert">
              The editor couldn't start: {editor.error}
            </p>
          )}
          {view && (
            <Chrome editor={editor} view={view} floatingToolbar={floatingToolbar} floatingStart={floatingStart} />
          )}
        </div>
      </EditorPane.Provider>
    </TooltipProvider>
  );
}
