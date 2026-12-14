"use client";

// The bar over the component at the selection: its name as a teacher says it, its choices, yes/no and
// numbers, Settings (a form for its texts, sizes and lists, so nobody writes Typst), a table's rows
// and columns, Delete; a component whose field opens on its own (a formula) opens it on a click or
// Enter. ➕ at a table's bottom and right edges add a row and a column.

import {
  type Component,
  type ComponentField,
  type ComponentSpec,
  componentFields,
  type EditorParamSpec,
  type EditorView,
  keepFocus,
  paneOf,
  placePopover,
  tableCommands,
  useComponentBar,
  useEditorView,
  useFieldDraft,
  useFormKeys,
  usePlacement,
  useTableEdges,
  wholeNumbers,
} from "@typstream/editor-react";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { type ReactNode, type RefObject, useRef } from "react";
import {
  EditorLayer,
  HintButton,
  PANEL,
  ToolButton,
  ToolSeparator,
  useDismiss,
} from "@/components/typst-editor/editor-ui";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

const LABEL = "flex flex-col gap-1 text-xs text-muted-foreground";

/** A field of a component's form: on its bar (`compact`), or in its Settings form. */
function Field({ field, compact = false, onDone }: { field: ComponentField; compact?: boolean; onDone?: () => void }) {
  const { param, onChange } = field;
  const d = useFieldDraft(field);
  if (compact) {
    if (param.type === "boolean")
      return (
        <HintButton
          label={param.help ? `${param.label}: ${param.help}` : param.label}
          pressed={d.current === "true"}
          onClick={() => onChange(d.current === "true" ? "false" : "true")}
        >
          {param.label}
        </HintButton>
      );
    if (d.choices)
      return (
        // biome-ignore lint/a11y/useSemanticElements: buttons pressed one at a time, as the bar's others are
        <span
          className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground"
          role="group"
          aria-label={param.label}
        >
          <span aria-hidden="true">{param.label}</span>
          <span className="inline-flex gap-px text-foreground">
            {d.choices.map((b) => (
              <ToolButton
                key={b.source}
                label={b.title}
                name={b.title}
                pressed={b.active}
                onClick={() => onChange(b.active && !param.maxPositional ? null : b.source)}
              >
                {b.label}
              </ToolButton>
            ))}
          </span>
        </span>
      );
    if (param.type === "choice")
      return (
        // biome-ignore lint/a11y/noLabelWithoutControl: the control is shadcn's, inside it
        <label
          className="inline-flex items-center gap-1.5 px-1 text-xs whitespace-nowrap text-muted-foreground"
          title={param.help}
        >
          {param.label}
          {/* What the call writes, or its default: the option the page shows. */}
          <NativeSelect
            size="sm"
            value={d.current ?? ""}
            onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
          >
            {!param.options?.some((o) => o.value === d.current) && (
              <NativeSelectOption value="">Default</NativeSelectOption>
            )}
            {param.options?.map((o) => (
              <NativeSelectOption key={o.value} value={o.value}>
                {o.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      );
  }
  if (param.type === "boolean")
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the control is shadcn's, inside it
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={(field.value ?? param.default) === "true"}
          onCheckedChange={(checked) => onChange(checked ? "true" : "false")}
        />
        {param.label}
      </label>
    );
  // A formula or formatted text: shown as its words, not typed over (that would flatten it).
  if (d.rich)
    return (
      <div className={LABEL}>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is shadcn's, inside it */}
        <label className={LABEL}>
          {param.label}
          <Textarea readOnly value={d.words} className="resize-none bg-muted text-muted-foreground" />
        </label>
        <small>This has a formula or formatting, so it can't be changed here.</small>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={(e) => {
            const fields = e.currentTarget.parentElement;
            onChange(null);
            // The plain field that takes its place.
            requestAnimationFrame(() => fields?.parentElement?.querySelector<HTMLElement>("textarea, input")?.focus());
          }}
        >
          Write it again as plain text
        </Button>
      </div>
    );
  let input: ReactNode;
  if (param.type === "choice")
    input = (
      <NativeSelect value={field.value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
        <NativeSelectOption value="">
          {param.default
            ? `${param.options?.find((o) => o.value === param.default)?.label ?? param.default} (default)`
            : "Default"}
        </NativeSelectOption>
        {param.options?.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    );
  else if (param.type === "color")
    input = (
      <input
        type="color"
        className="h-8 w-full rounded-md border"
        value={d.text || "#000000"}
        onChange={(e) => d.commit(e.target.value)}
      />
    );
  else if (param.type === "content" || (param.type === "list" && param.item !== "number"))
    input = (
      <Textarea
        value={d.text}
        rows={param.type === "list" ? 4 : undefined}
        placeholder={d.placeholder}
        className="min-h-14 font-mono text-sm"
        onChange={(e) => d.commit(e.target.value)}
        onBlur={d.settle}
      />
    );
  else {
    const number = param.type === "number";
    input = (
      <Input
        type="text"
        inputMode={number ? (wholeNumbers(param) ? "numeric" : "decimal") : undefined}
        autoComplete="off"
        value={d.text}
        placeholder={d.placeholder}
        aria-invalid={d.error !== null || undefined}
        className={compact ? "h-7 w-[4.5em] px-1.5" : "h-8"}
        onChange={(e) => d.commit(e.target.value)}
        onKeyDown={(e) => {
          d.stepKeys(e);
          if (compact && e.key === "Enter") {
            e.preventDefault();
            onDone?.();
          }
        }}
        onBlur={d.settle}
      />
    );
  }
  if (compact)
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the control is `input`, a field of the kind above
      <label
        className="inline-flex items-center gap-1.5 px-1 text-xs whitespace-nowrap text-muted-foreground"
        title={d.error ?? d.help}
      >
        {param.label}
        {input}
      </label>
    );
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is `input`, a field of the kind above
    <label className={LABEL}>
      {param.label}
      {input}
      {d.error !== null ? (
        <small className="text-destructive" role="alert">
          {d.error}
        </small>
      ) : (
        d.help && <small>{d.help}</small>
      )}
    </label>
  );
}

/** Fields for a component's arguments: `params`, in its Settings form, or `compact` on its bar. */
function ComponentForm({
  view,
  component,
  spec,
  params,
  compact,
  onDone,
}: {
  view: EditorView;
  component: Component;
  spec: ComponentSpec;
  params: readonly EditorParamSpec[];
  compact?: boolean;
  onDone?: () => void;
}) {
  return (
    <>
      {componentFields(view, component, spec, params).map((field) => (
        <Field key={field.param.name} field={field} compact={compact} onDone={onDone} />
      ))}
    </>
  );
}

/**
 * A form in a panel by its component (under it, or above its bar where there is no room under), that
 * follows it as it grows: the keyboard starts in its first field; Enter in a one-line field, Tab past
 * its ends, Escape or a press outside close it. A `header` (the component's name and Delete) is above
 * the form, outside its keys: the focus never starts there, and Shift+Tab from the first field closes it.
 */
function FormPanel({
  view,
  label,
  anchor,
  onClose,
  ignore,
  select = true,
  header,
  children,
}: {
  view: EditorView;
  label: string;
  anchor: () => { left: number; top: number; right: number; bottom: number } | null;
  onClose: () => void;
  ignore?: RefObject<HTMLElement | null>;
  select?: boolean;
  header?: ReactNode;
  children: ReactNode;
}) {
  const keys = useFormKeys(onClose, select);
  const panel = useRef<HTMLDivElement>(null);
  useDismiss(panel, onClose, {
    ignore,
    // Firefox and WebKit don't blur a field the form takes away: the keys go back to the document here.
    onEscape: () => {
      onClose();
      view.focus();
    },
  });
  const placed = usePlacement(() => {
    const a = anchor();
    const el = panel.current;
    if (!a || !el) return null;
    return placePopover(a, { width: el.offsetWidth, height: el.offsetHeight }, paneOf(view));
  });
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={label}
      data-slot="component-form"
      className={cn(PANEL, "z-40 w-[280px]")}
      style={placed ?? { left: 0, top: 0, opacity: 0 }}
    >
      {header}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys of the fields inside */}
      <div ref={keys.ref} className="contents" onKeyDown={keys.onKeyDown}>
        {children}
      </div>
    </div>
  );
}

export function ComponentBar() {
  const view = useEditorView() as EditorView;
  const b = useComponentBar();
  const settingsButton = useRef<HTMLButtonElement>(null);
  const { component, spec, label, table } = b;
  if (!component) return null;
  const merged = b.fieldOpen && !!b.field;
  return (
    <EditorLayer>
      <div
        ref={b.ref}
        data-slot="component-bar"
        className="z-50 flex animate-in flex-wrap items-center gap-px rounded-lg bg-popover p-0.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 fade-in-0 motion-reduce:animate-none"
        role="toolbar"
        aria-label={label}
        aria-hidden={merged || undefined}
        style={b.style}
      >
        <span className="inline-flex items-center gap-1.5 px-1.5 text-[13px] font-semibold [&_svg]:size-[15px]">
          <EditorIcon name={b.icon} />
          {label}
        </span>
        {spec && b.barParams.length > 0 && (
          <>
            <ToolSeparator />
            <ComponentForm
              view={view}
              component={component}
              spec={spec}
              params={b.barParams}
              compact
              onDone={() => view.focus()}
            />
          </>
        )}
        {b.formParams.length > 0 && (
          <ToolButton
            ref={settingsButton}
            label="Settings"
            aria-haspopup="dialog"
            aria-expanded={b.settings}
            onClick={() => b.setSettings(!b.settings)}
          >
            Settings
          </ToolButton>
        )}
        {table && (
          <>
            <ToolSeparator />
            <HintButton
              label="Add a row above"
              icon="arrow-up-to-line"
              onClick={() => b.run(tableCommands.addRowAbove)}
            />
            <HintButton
              label="Add a row below"
              icon="arrow-down-to-line"
              onClick={() => b.run(tableCommands.addRowBelow)}
            />
            <HintButton
              label="Add a column left"
              icon="arrow-left-to-line"
              onClick={() => b.run(tableCommands.addColumnLeft)}
            />
            <HintButton
              label="Add a column right"
              icon="arrow-right-to-line"
              onClick={() => b.run(tableCommands.addColumnRight)}
            />
            <ToolSeparator />
            <HintButton label="Delete the row" icon="rows" onClick={() => b.run(tableCommands.deleteRow)} />
            <HintButton label="Delete the column" icon="columns" onClick={() => b.run(tableCommands.deleteColumn)} />
          </>
        )}
        <ToolSeparator />
        <HintButton label={`Delete the ${label.toLowerCase()}`} icon="trash" onClick={b.remove} />
      </div>
      {b.settings && spec && b.shown && (
        <FormPanel
          view={view}
          label={`${label} settings`}
          anchor={b.anchor}
          ignore={settingsButton}
          onClose={() => b.setSettings(false)}
        >
          <ComponentForm view={view} component={component} spec={spec} params={b.formParams} />
        </FormPanel>
      )}
      {merged && b.field && spec && b.shown && (
        <FormPanel
          view={view}
          label={label}
          anchor={b.anchor}
          select={false}
          onClose={() => b.setFieldOpen(false)}
          // The bar's name and Delete, at the top of the field's panel.
          header={
            <div className="flex items-center gap-1.5 text-[13px] font-semibold [&_svg]:size-[15px]">
              <EditorIcon name={b.icon} />
              {label}
              <HintButton
                label={`Delete the ${label.toLowerCase()}`}
                icon="trash"
                className="ml-auto"
                onClick={b.remove}
              />
            </div>
          }
        >
          <ComponentForm view={view} component={component} spec={spec} params={[b.field]} />
        </FormPanel>
      )}
      {table && b.shown && <TableEdges />}
    </EditorLayer>
  );
}

/** ➕ at a table's bottom and right edges: a row after the last, a column after the last. */
function TableEdges() {
  const e = useTableEdges();
  const edge = (label: string, at: typeof e.row) =>
    at && (
      <button
        type="button"
        data-slot="table-edge"
        className="z-[35] inline-flex items-center justify-center rounded-full border bg-popover text-foreground opacity-85 shadow-sm transition hover:scale-110 hover:bg-primary hover:text-primary-foreground hover:opacity-100 [&_svg]:size-3"
        title={label}
        aria-label={label}
        style={at.style}
        onMouseDown={keepFocus}
        onClick={at.add}
      >
        <Plus aria-hidden="true" />
      </button>
    );
  return (
    <>
      {edge("Add a row", e.row)}
      {edge("Add a column", e.column)}
    </>
  );
}
