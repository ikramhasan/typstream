"use client";

// <TypstEditor>: a Typst document edited on its own pages, with the toolbars, menus, bars and forms
// around them, put together from the pieces. The editing is @typstream/editor-react's
// (`useTypstEditor`); this file and the ones it imports are yours, installed from typstream's registry:
// compose your own editor from the same pieces (below), or change these. `npx shadcn add
// https://typstream.vercel.app/r/typst-editor.json` again brings typstream's changes (diff them first).
//
//   const editor = useTypstEditor({ source, onChange, plugins });
//   <TypstEditorProvider editor={editor}>
//     <EditorRoot>
//       <FixedToolbar>
//         <FixedToolbarButtons />
//         <ToolbarEnd><Button onClick={save}>Save</Button></ToolbarEnd>
//       </FixedToolbar>
//       <EditorPages />
//       <FloatingToolbar><FloatingToolbarButtons /></FloatingToolbar>
//       <EditorOverlays />
//     </EditorRoot>
//   </TypstEditorProvider>

import {
  EditorPages,
  EditorReady,
  type TypstEditorOptions,
  TypstEditorProvider,
  useEditorRef,
  useTypstEditor,
} from "@typstream/editor-react";
import { cn } from "cn";
import { type CSSProperties, memo, type ReactNode } from "react";
import { ComponentBar } from "@/components/typst-editor/component-bar";
import { EquationPanel } from "@/components/typst-editor/equation-panel";
import { FindBar } from "@/components/typst-editor/find-bar";
import { FixedToolbarButtons } from "@/components/typst-editor/fixed-toolbar-buttons";
import { FloatingToolbar } from "@/components/typst-editor/floating-toolbar";
import { FloatingToolbarButtons } from "@/components/typst-editor/floating-toolbar-buttons";
import { UploadVeils } from "@/components/typst-editor/image-menu";
import { SlashMenu } from "@/components/typst-editor/insert-menu";
import { FixedToolbar } from "@/components/typst-editor/toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";

export interface EditorRootProps {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * The element around the editor's toolbars and pages: its menus and bars stay inside it, a press on
 * the room between its controls leaves the caret in the document. Says why if the editor couldn't start.
 */
export function EditorRoot({ children, className, style }: EditorRootProps) {
  const editor = useEditorRef();
  return (
    <TooltipProvider>
      <div
        className={cn("relative flex min-w-0 flex-col text-sm text-foreground", className)}
        style={style}
        {...editor.rootProps}
      >
        {children}
        {editor.error && (
          <p className="mt-1.5 text-xs text-muted-foreground" role="alert">
            The editor couldn't start: {editor.error}
          </p>
        )}
      </div>
    </TooltipProvider>
  );
}

/**
 * What floats over the pages besides the floating toolbar: the bar over a component and its forms,
 * an equation's field, the slash menu, the find bar, and the veils over images uploading.
 */
export function EditorOverlays() {
  const editor = useEditorRef();
  return (
    <EditorReady>
      <UploadVeils />
      <FindBar />
      {!editor.readOnly && (
        <>
          <ComponentBar />
          <EquationPanel />
          <SlashMenu />
        </>
      )}
    </EditorReady>
  );
}

/** The default editor's layout: rendered again only when its editor's state does, not on every key. */
const Layout = memo(function Layout({ className, style }: EditorRootProps) {
  const editor = useEditorRef();
  return (
    <EditorRoot className={className} style={style}>
      {!editor.readOnly && (
        <FixedToolbar>
          <FixedToolbarButtons />
        </FixedToolbar>
      )}
      <EditorPages />
      {!editor.readOnly && (
        <FloatingToolbar>
          <FloatingToolbarButtons />
        </FloatingToolbar>
      )}
      <EditorOverlays />
    </EditorRoot>
  );
});

export interface TypstEditorProps extends TypstEditorOptions {
  className?: string;
  style?: CSSProperties;
}

/**
 * The typstream editor: `source` shown as its pages and edited on them, with the default toolbars.
 * For other toolbars, compose your own from the same pieces (see this file's top).
 */
export function TypstEditor({ className, style, ...options }: TypstEditorProps) {
  const editor = useTypstEditor(options);
  return (
    <TypstEditorProvider editor={editor}>
      <Layout className={className} style={style} />
    </TypstEditorProvider>
  );
}
