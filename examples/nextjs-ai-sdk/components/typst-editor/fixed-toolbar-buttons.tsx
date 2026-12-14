"use client";

// The fixed toolbar's buttons, laid out as Google Docs' are: Insert, search, undo, redo, print and
// paint format, zoom, the text style, the font and its size, bold, italic, underline and the colours,
// link and image, alignment, lists, indentation and clear formatting, then the plugins' own items, and
// their switches at the end. This file is yours: move, drop or add buttons and groups.

import { ImageMenu } from "@/components/typst-editor/image-menu";
import { InsertMenu } from "@/components/typst-editor/insert-menu";
import { ToolbarEnd, ToolbarGroup } from "@/components/typst-editor/toolbar";
import {
  ItemButton,
  MarkButton,
  PaintFormatButton,
  PluginToolbarItems,
  PrintButton,
  RedoButton,
  SearchButton,
  SwitchButtons,
  UndoButton,
} from "@/components/typst-editor/toolbar-buttons";
import { ZoomMenu } from "@/components/typst-editor/zoom-menu";

export function FixedToolbarButtons() {
  return (
    <>
      {/* Insert first, where Google Docs' Insert menu is: a question, a table or an equation is what a
          teacher adds most, so it is the last to go into the ⋮ menu. */}
      <ToolbarGroup name="add">
        <InsertMenu />
      </ToolbarGroup>
      <ToolbarGroup name="tools">
        <SearchButton />
        <UndoButton />
        <RedoButton />
        <PrintButton />
        <PaintFormatButton />
      </ToolbarGroup>
      <ToolbarGroup name="zoom">
        <ZoomMenu />
      </ToolbarGroup>
      <ToolbarGroup name="styles">
        <ItemButton item="styles" />
      </ToolbarGroup>
      <ToolbarGroup name="font">
        <ItemButton item="font" />
      </ToolbarGroup>
      <ToolbarGroup name="size">
        <ItemButton item="size" />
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
        <ImageMenu />
      </ToolbarGroup>
      <ToolbarGroup name="align">
        <ItemButton item="align" />
      </ToolbarGroup>
      <ToolbarGroup name="list">
        <ItemButton item="list" />
        <ItemButton item="enum" />
      </ToolbarGroup>
      <ToolbarGroup name="indent">
        <ItemButton item="outdent" />
        <ItemButton item="indent" />
      </ToolbarGroup>
      <ToolbarGroup name="clear">
        <ItemButton item="clear-formatting" />
      </ToolbarGroup>
      <ToolbarGroup name="script">
        <MarkButton mark="strike" label="Strikethrough" icon="strikethrough" shortcut="Mod-Shift-x" />
        <MarkButton mark="sub" label="Subscript" icon="subscript" shortcut="Mod-," />
        <MarkButton mark="super" label="Superscript" icon="superscript" shortcut="Mod-." />
      </ToolbarGroup>
      <PluginToolbarItems />
      <ToolbarEnd>
        <SwitchButtons />
      </ToolbarEnd>
    </>
  );
}
