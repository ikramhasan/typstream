"use client";

// An equation's field, under the selected equation: its formula typed as a teacher says it (x^2,
// a/b, sqrt(x), pi), keys for what is hard to type, and whether it is on its own line. The page shows
// each formula it can; an unfinished one waits in the field.

import { type EditorView, MATH_KEYS, useEquationField } from "@typstream/editor-react";
import { cn } from "cn";
import { EditorLayer, HintButton, PANEL } from "@/components/typst-editor/editor-ui";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";

export function EquationPanel({ view }: { view: EditorView }) {
  const q = useEquationField(view);
  if (!q.open) return null;
  return (
    <EditorLayer>
      <div
        ref={q.panelRef}
        className={cn(PANEL, "z-40 w-[280px]")}
        style={q.style}
        role="dialog"
        aria-label="Equation"
        onFocus={q.onFocus}
        onBlur={q.onBlur}
      >
        <div className="flex items-center gap-1.5 text-[13px] font-semibold [&_svg]:size-[15px]">
          <EditorIcon name="radical" />
          Equation
          <HintButton label="Done" icon="x" className="ml-auto" onClick={() => q.close(true)} />
        </div>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is shadcn's, inside it */}
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Formula
          <Textarea
            ref={q.fieldRef}
            value={q.draft}
            spellCheck={false}
            className="min-h-14 font-mono text-sm"
            aria-invalid={q.alert !== null || undefined}
            onChange={(e) => q.type(e.target.value, e.target.selectionStart)}
            onKeyDown={q.onKeyDown}
          />
          {q.alert !== null ? (
            <small className="text-destructive" role="alert">
              {q.alert}
            </small>
          ) : (
            <small>{q.hint}</small>
          )}
        </label>
        <div className="flex flex-wrap gap-1">
          {MATH_KEYS.map((k) => (
            <Button
              key={k.label}
              variant="outline"
              size="xs"
              className="min-w-8 font-serif"
              aria-label={k.title}
              title={k.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => q.insertKey(k.insert)}
            >
              {k.label}
            </Button>
          ))}
        </div>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is shadcn's, inside it */}
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={q.display}
            onCheckedChange={(checked) => q.setDisplay(checked)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "Escape") return;
              e.preventDefault();
              q.close(e.key === "Enter");
            }}
          />
          On its own line
        </label>
      </div>
    </EditorLayer>
  );
}
