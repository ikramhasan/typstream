"use client";
// A live editor in the docs: the registry's pieces (components/typst-editor/, what `shadcn add`
// installs) composed on the document in the code block inside it (remarkTypstPreview copies its text
// into `source`), with edu's components, and the source it writes beside it.

import { EditorPages, TypstEditorProvider, useTypstEditor } from "@typstream/editor-react";
import { edu } from "@typstream/edu";
import { mindmap } from "@typstream/mindmap";
import { memo, useState } from "react";
import { htmlCompat, universe } from "typstream";
import { FixedToolbarButtons } from "@/components/typst-editor/fixed-toolbar-buttons";
import { FloatingToolbar } from "@/components/typst-editor/floating-toolbar";
import { FloatingToolbarButtons } from "@/components/typst-editor/floating-toolbar-buttons";
import { FixedToolbar } from "@/components/typst-editor/toolbar";
import { EditorOverlays, EditorRoot } from "@/components/typst-editor/typst-editor";
import { cn } from "@/lib/cn";

const PLUGINS = [htmlCompat, universe, edu, mindmap];

/** An upload that takes a moment, as a real one does, and names a made-up address. */
const upload = (file: File) =>
  new Promise<string>((resolve) =>
    setTimeout(() => resolve(`https://uploads.example.org/${encodeURIComponent(file.name)}`), 1500),
  );

export interface EditorPreviewProps {
  /** The document; filled from the child code block at build time. */
  source?: string;
  /** Height of the editor, in pixels. */
  height?: number;
  /** Show the fixed toolbar. */
  toolbar?: boolean;
  /** Show the floating toolbar over a selection. */
  floatingToolbar?: boolean;
  /** Offer image uploads (to nowhere: the address is made up). */
  uploads?: boolean;
  children?: React.ReactNode;
}

const Layout = memo(function Layout({ toolbar, floatingToolbar }: { toolbar: boolean; floatingToolbar: boolean }) {
  return (
    <EditorRoot>
      {toolbar && (
        <FixedToolbar>
          <FixedToolbarButtons />
        </FixedToolbar>
      )}
      <EditorPages />
      {floatingToolbar && (
        <FloatingToolbar>
          <FloatingToolbarButtons />
        </FloatingToolbar>
      )}
      <EditorOverlays />
    </EditorRoot>
  );
});

export function EditorPreview({
  source = "",
  height = 480,
  toolbar = true,
  floatingToolbar = true,
  uploads = false,
}: EditorPreviewProps) {
  const [text, setText] = useState(source);
  const [showSource, setShowSource] = useState(false);
  const editor = useTypstEditor({
    source: text,
    onChange: setText,
    plugins: PLUGINS,
    layout: "fit-width",
    ...(uploads ? { uploadImage: upload } : {}),
  });
  return (
    <div className="not-prose my-6 overflow-hidden rounded-xl border bg-fd-card">
      <div className="overflow-auto bg-fd-muted/50 p-3" style={{ height }}>
        <TypstEditorProvider editor={editor}>
          <Layout toolbar={toolbar} floatingToolbar={floatingToolbar} />
        </TypstEditorProvider>
      </div>
      <div className="border-t text-xs">
        <button
          type="button"
          className="w-full px-3 py-2 text-left text-fd-muted-foreground hover:text-fd-foreground"
          aria-expanded={showSource}
          onClick={() => setShowSource((s) => !s)}
        >
          {showSource ? "Hide" : "Show"} the Typst it writes
        </button>
        <pre className={cn("max-h-56 overflow-auto px-3 pb-3 whitespace-pre-wrap", !showSource && "hidden")}>
          {text}
        </pre>
      </div>
    </div>
  );
}
