"use client";

// The fixed toolbar's buttons, laid out as Word's ribbon: a Home tab (undo, the clipboard, the font,
// the paragraph, the styles, find and replace), an Insert tab (everything the plugins insert, pages
// and lines, tables and pictures, links, equations, and a menu for each group of a plugin's
// components), and a View tab (zoom, print); the plugins' switches at the end, by the tabs. Each group
// keeps its place in the row by its `priority`: the lowest go into the ⋮ menu first. This file is
// yours: move, drop or add tabs, groups and buttons.

import { FontSizeField } from "@/components/typst-editor/font-size";
import { ImageMenu } from "@/components/typst-editor/image-menu";
import { InsertGroupMenus, InsertItemButton, InsertMenu, TablePicker } from "@/components/typst-editor/insert-menu";
import { ToolbarEnd, ToolbarGroup, ToolbarRow, ToolbarStack, ToolbarTab } from "@/components/typst-editor/toolbar";
import {
  CopyButton,
  CutButton,
  GrowFontButton,
  ItemButton,
  MarkButton,
  PaintFormatButton,
  PasteButton,
  PluginToolbarItems,
  PrintButton,
  RedoButton,
  ReplaceButton,
  SearchButton,
  ShrinkFontButton,
  StyleGallery,
  SwitchButtons,
  UndoButton,
} from "@/components/typst-editor/toolbar-buttons";
import { ZoomButton, ZoomMenu } from "@/components/typst-editor/zoom-menu";

export function FixedToolbarButtons() {
  return (
    <>
      <ToolbarTab name="Home">
        <ToolbarGroup name="history" label="Undo" priority={18}>
          <ToolbarStack>
            <UndoButton />
            <RedoButton />
          </ToolbarStack>
        </ToolbarGroup>
        <ToolbarGroup name="clipboard" label="Clipboard" priority={12}>
          <PasteButton />
          <ToolbarStack>
            <ToolbarRow>
              <CutButton />
              <CopyButton />
            </ToolbarRow>
            <ToolbarRow>
              <PaintFormatButton />
            </ToolbarRow>
          </ToolbarStack>
        </ToolbarGroup>
        <ToolbarGroup name="font" label="Font" priority={19}>
          <ToolbarStack>
            <ToolbarRow>
              <ItemButton item="font" />
              <FontSizeField />
              <GrowFontButton />
              <ShrinkFontButton />
              <ItemButton item="change-case" />
              <ItemButton item="clear-formatting" />
            </ToolbarRow>
            <ToolbarRow>
              <MarkButton mark="strong" label="Bold" icon="bold" shortcut="Mod-b" />
              <MarkButton mark="emph" label="Italic" icon="italic" shortcut="Mod-i" />
              <MarkButton mark="underline" label="Underline" icon="underline" shortcut="Mod-u" />
              <MarkButton mark="strike" label="Strikethrough" icon="strikethrough" shortcut="Mod-Shift-x" />
              <MarkButton mark="sub" label="Subscript" icon="subscript" shortcut="Mod-," />
              <MarkButton mark="super" label="Superscript" icon="superscript" shortcut="Mod-." />
              <ItemButton item="highlight" />
              <ItemButton item="color" />
            </ToolbarRow>
          </ToolbarStack>
        </ToolbarGroup>
        <ToolbarGroup name="paragraph" label="Paragraph" priority={16}>
          <ToolbarStack>
            <ToolbarRow>
              <ItemButton item="list" />
              <ItemButton item="enum" />
              <ItemButton item="outdent" />
              <ItemButton item="indent" />
              <ItemButton item="sort" />
            </ToolbarRow>
            <ToolbarRow>
              <ItemButton item="align-left" />
              <ItemButton item="align-center" />
              <ItemButton item="align-right" />
            </ToolbarRow>
          </ToolbarStack>
        </ToolbarGroup>
        <ToolbarGroup name="styles" label="Styles" priority={8}>
          <StyleGallery />
        </ToolbarGroup>
        <PluginToolbarItems />
        <ToolbarGroup name="editing" label="Editing" priority={2}>
          <ToolbarStack>
            <SearchButton />
            <ReplaceButton />
          </ToolbarStack>
        </ToolbarGroup>
      </ToolbarTab>
      <ToolbarTab name="Insert">
        {/* Everything the plugins insert, searchable: what a teacher adds most, the last to go. */}
        <ToolbarGroup name="add" label="Insert" priority={19}>
          <InsertMenu large />
        </ToolbarGroup>
        <ToolbarGroup name="pages" label="Pages" priority={12}>
          <InsertItemButton item="page-break" large />
          <InsertItemButton item="divider" label="Line" large />
        </ToolbarGroup>
        <ToolbarGroup name="insert" label="Tables and pictures" priority={18}>
          <TablePicker large />
          <ImageMenu large />
          <ItemButton item="link" large />
        </ToolbarGroup>
        <ToolbarGroup name="symbols" label="Equations" priority={16}>
          <InsertItemButton item="equation" large />
          <InsertItemButton item="inline-equation" label="Inline" large />
        </ToolbarGroup>
        <ToolbarGroup name="components" label="Components" priority={14}>
          <InsertGroupMenus />
        </ToolbarGroup>
      </ToolbarTab>
      <ToolbarTab name="View">
        <ToolbarGroup name="zoom" label="Zoom" priority={19}>
          <ZoomMenu large />
          <ZoomButton zoom={1} label="100%" large />
          <ZoomButton zoom="fit" large />
        </ToolbarGroup>
        <ToolbarGroup name="tools" label="Print" priority={18}>
          <PrintButton large />
        </ToolbarGroup>
      </ToolbarTab>
      <ToolbarEnd>
        <SwitchButtons />
      </ToolbarEnd>
    </>
  );
}
