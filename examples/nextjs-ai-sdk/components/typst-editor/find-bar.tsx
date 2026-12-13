"use client";

// Find and replace (Ctrl+F; with its replace row, Ctrl+H): the matches highlighted on the pages, the
// one it is on selected; Enter and Shift+Enter to the next and previous, Escape back to the document.

import {
  type FindSession,
  keepFocus,
  REPLACE_KEY,
  type TypstEditorController,
  useFindBar,
} from "@typstream/editor-react";
import { cn } from "cn";
import { EditorLayer, HintButton, PANEL } from "@/components/typst-editor/editor-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function Bar({ editor, session }: { editor: TypstEditorController; session: FindSession }) {
  const f = useFindBar(editor, session);
  return (
    <EditorLayer>
      {/* Escape anywhere in it closes it. */}
      <search
        data-slot="find-bar"
        className={cn(PANEL, "z-[55] gap-1.5 p-2")}
        aria-label={f.replacing ? "Find and replace" : "Find in document"}
        style={f.style}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          f.close();
        }}
      >
        <div className="flex items-center gap-0.5">
          <Input
            ref={f.fieldRef}
            className="h-8 min-w-0 flex-1"
            aria-label="Find in document"
            placeholder="Find in document"
            value={f.query}
            onChange={(e) => f.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              f.next(e.shiftKey ? -1 : 1);
            }}
          />
          <span className="min-w-14 px-1 text-right text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {f.count}
          </span>
          <HintButton
            label="Previous"
            icon="arrow-up"
            shortcut="Shift-Enter"
            disabled={f.matches.length === 0}
            onClick={() => f.next(-1)}
          />
          <HintButton
            label="Next"
            icon="arrow-down"
            shortcut="Enter"
            disabled={f.matches.length === 0}
            onClick={() => f.next(1)}
          />
          <HintButton
            label="Match case"
            icon="case-sensitive"
            pressed={!!f.options.matchCase}
            onClick={() => f.toggleOption("matchCase")}
          />
          <HintButton
            label="Whole words"
            icon="whole-word"
            pressed={!!f.options.wholeWord}
            onClick={() => f.toggleOption("wholeWord")}
          />
          {!editor.readOnly && (
            <HintButton
              label="Replace"
              icon="replace"
              shortcut={REPLACE_KEY}
              pressed={f.replacing}
              onClick={() => f.setReplacing(!f.replacing)}
            />
          )}
          <HintButton label="Close" icon="x" shortcut="Escape" onClick={f.close} />
        </div>
        {f.replacing && (
          <div className="flex items-center gap-1">
            <Input
              className="h-8 min-w-0 flex-1"
              aria-label="Replace with"
              placeholder="Replace with"
              value={f.replacement}
              onChange={(e) => f.setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                f.replaceOne();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={f.matches.length === 0}
              onMouseDown={keepFocus}
              onClick={f.replaceOne}
            >
              Replace
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={f.matches.length === 0}
              onMouseDown={keepFocus}
              onClick={f.replaceAll}
            >
              Replace all
            </Button>
          </div>
        )}
      </search>
    </EditorLayer>
  );
}

/** The find bar while the editor's search is open (Ctrl+F, Ctrl+H, the toolbar's search). */
export function FindBar({ editor }: { editor: TypstEditorController }) {
  // Opened again (Ctrl+F while open): its field takes the keys again.
  return editor.find ? <Bar key={editor.find.opened} editor={editor} session={editor.find} /> : null;
}
