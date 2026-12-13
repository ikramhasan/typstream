"use client";

// The floating toolbar's buttons, over a selection: what the block is, the marks, the colours, a link.
// This file is yours: move, drop or add buttons and groups.

import { ToolbarGroup } from "@/components/typst-editor/toolbar";
import { ItemButton, MarkButton, PluginToolbarItems } from "@/components/typst-editor/toolbar-buttons";

export function FloatingToolbarButtons() {
  return (
    <>
      <ToolbarGroup name="block">
        <ItemButton item="turn-into" />
      </ToolbarGroup>
      <ToolbarGroup name="marks">
        <MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" />
        <MarkButton mark="emph" label="Italic" icon="italic" shortcut="Mod-i" />
        <MarkButton mark="underline" label="Underline" icon="underline" shortcut="Mod-u" />
      </ToolbarGroup>
      <ToolbarGroup name="color">
        <ItemButton item="color" />
        <ItemButton item="highlight" />
      </ToolbarGroup>
      <ToolbarGroup name="insert">
        <ItemButton item="link" />
      </ToolbarGroup>
      <ToolbarGroup name="script">
        <MarkButton mark="strike" label="Strikethrough" icon="strikethrough" shortcut="Mod-Shift-x" />
      </ToolbarGroup>
      <PluginToolbarItems where="floating" />
    </>
  );
}
