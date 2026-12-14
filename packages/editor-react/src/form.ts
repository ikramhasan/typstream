// A component's form: fields for the arguments its plugin lists (`EditorComponentSpec.params`), so
// nobody writes Typst. What a field's text is as Typst (or why it can't be written), what it shows
// for an argument, and the edits that set an argument (a positional one, a list heading a table's
// columns, a title following its kind).

import type { EditorParamSpec, TextEdit } from "@typstream/core";
import {
  argumentOf,
  type Component,
  type ComponentSpec,
  type EditorState,
  type EditorView,
  EMPTY_LINE,
  escapeMarkup,
  mapSelection,
  readString,
  type Selection,
  setArgument,
  type Transaction,
  typstString,
} from "@typstream/editor-core";
import { parse, type SyntaxNode } from "@typstream/syntax";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReadyView } from "./context";

/** A component's spec from the plugins, by its function's name. @beta */
export const specOf = (view: EditorView, name: string): ComponentSpec | undefined => {
  for (let i = view.plugins.length - 1; i >= 0; i--) {
    const spec = view.plugins[i]?.components?.find((c) => c.name === name);
    if (spec) return spec;
  }
  return undefined;
};

// ---------------------------------------------------------------------------
// Form fields

const NUMBER = /^-?(\d+(\.\d+)?|\.\d+)$/;
const LENGTH = /^(-?)(\d+(?:\.\d+)?|\.\d+)\s*(pt|mm|cm|in|em|%|fr)?$/;
/** A length on the way to one: a number, or a number and the first letter of a unit. */
const LENGTH_PARTIAL = /^-?(\d+\.?\d*|\.\d*)?\s*[pmcief]?$/;
/** Points in a unit (an em at the 11pt the documents are set in), for a size's upper bound. */
const POINTS: Record<string, number> = { pt: 1, mm: 2.835, cm: 28.35, in: 72, em: 11 };
/** The longest size a field writes: 20in, more than any page a worksheet is printed on. */
const MAX_POINTS = 1440;

/** `1,5` as `1.5`, `2,5cm` as `2.5cm`: a decimal comma is a decimal point. */
const decimal = (value: string): string => value.replace(/^(-?\d*),(?=\d*\s*[a-z%]*$)/, "$1.");

/** Whether a number field takes whole numbers only (its step is one). */
const whole = (param: EditorParamSpec): boolean => param.step !== undefined && Number.isInteger(param.step);

/** What a number field asks for, in words. */
const numberHint = (param: EditorParamSpec, max: number | undefined): string => {
  const what = whole(param) ? "A whole number" : "A number";
  if (param.min !== undefined && max !== undefined) return `${what} from ${param.min} to ${max}.`;
  if (param.min !== undefined) return `${what}, ${param.min} or more.`;
  if (max !== undefined) return `${what}, at most ${max}.`;
  return `${what}.`;
};

/** The unit a bare number takes in a length field: its default's, else centimetres. */
const unitOf = (param: EditorParamSpec): string => /(pt|mm|cm|in|em|%|fr)$/.exec(param.default ?? "")?.[1] ?? "cm";

/**
 * What a field's text is as Typst: its `source` (`null` leaves the argument out, its default), or
 * why it can't be written. `partial` says it is on the way to something valid (`-`, `2.`, `2c`):
 * no message yet, and nothing written.
 */
const check = (
  param: EditorParamSpec,
  raw: string,
  max: number | undefined = param.max,
): { source: string | null } | { error: string; partial?: boolean } => {
  if (raw === "") return { source: null };
  switch (param.type) {
    case "number": {
      const value = decimal(raw.trim());
      if (value === "") return { source: null };
      const error = numberHint(param, max);
      if (/^-?\.?$/.test(value) || (!whole(param) && /^-?\d+\.$/.test(value))) return { error, partial: true };
      if (!NUMBER.test(value) || (whole(param) && !/^-?\d+$/.test(value))) return { error };
      const n = Number(value);
      // Out of range (the fifth of three options, negative points): not written.
      if ((param.min !== undefined && n < param.min) || (max !== undefined && n > max)) return { error };
      return { source: value };
    }
    case "length": {
      const value = decimal(raw.trim());
      if (value === "") return { source: null };
      const m = LENGTH.exec(value);
      if (!m) {
        const error = `A size like ${param.default ?? `4${unitOf(param)}`}: a number and cm, mm, em, pt or %.`;
        return LENGTH_PARTIAL.test(value) && !value.startsWith("-") ? { error, partial: true } : { error };
      }
      const n = Number(m[2]);
      if (m[1] === "-" || n === 0) return { error: "More than 0." };
      const unit = m[3] ?? unitOf(param);
      const points = POINTS[unit];
      if (points === undefined ? n > 100 : n * points > MAX_POINTS)
        return { error: `At most ${points === undefined ? 100 : Math.floor(MAX_POINTS / points)}${unit}.` };
      return { source: `${m[2]}${unit}` };
    }
    case "text":
      return { source: typstString(raw) };
    case "content":
      return { source: `[${escapeMarkup(raw)}]` };
    case "color":
      return { source: `rgb("${raw}")` };
    case "list": {
      if (param.item === "number") {
        const value = raw.trim();
        if (value === "") return { source: null };
        if (/^none$/i.test(value)) return { source: "none" };
        const parts = value.split(/[\s,;]+/).filter(Boolean);
        if (parts.some((part) => !NUMBER.test(part))) {
          const error = "Numbers with commas between them: 4, 3, 2, 1.";
          const partial = /^[\d\s,;.-]*$/.test(value) || "none".startsWith(value.toLowerCase());
          return partial ? { error, partial } : { error };
        }
        return { source: `(${parts.join(", ")}${parts.length === 1 ? "," : ""})` };
      }
      const items = raw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      if (items.length === 0) return { source: null };
      return {
        source: `(${items.map((item) => `[${escapeMarkup(item)}]`).join(", ")}${items.length === 1 ? "," : ""})`,
      };
    }
    default:
      return { source: raw };
  }
};

const NOT_ARGUMENTS = new Set(["LeftParen", "RightParen", "Comma", "Space", "LineComment", "BlockComment"]);

/**
 * A list argument's items, as Typst source: `[Good]` and `[Fair]` of `([Good], [Fair])`. `null`
 * when it isn't written as a list of values (`auto`, a variable, a spread).
 */
export const listItems = (source: string): string[] | null => {
  const text = `#${source}`;
  const node = parse(text).children[1];
  if (!node || node.to !== text.length || (node.kind !== "Array" && node.kind !== "Parenthesized")) return null;
  const items = node.children.filter((k) => !NOT_ARGUMENTS.has(k.kind));
  return items.some((k) => k.kind === "Named" || k.kind === "Spread")
    ? null
    : items.map((k) => text.slice(k.from, k.to));
};

/** A list's item as a parameter of its own, for what a content field does with one. */
const itemOf = (param: EditorParamSpec): EditorParamSpec => ({ ...param, type: "content" });

/** What the field shows for an argument's source. */
export const display = (param: EditorParamSpec, source: string | null): string => {
  if (source === null) return "";
  if (param.type === "list") {
    if (source === "auto" || source === "none") return source === "none" && param.item === "number" ? source : "";
    const items = listItems(source);
    if (!items) return source;
    return param.item === "number" ? items.join(", ") : items.map((item) => display(itemOf(param), item)).join("\n");
  }
  if ((param.type === "text" || param.type === "content") && (source === "none" || source === "auto")) return "";
  if (param.type === "text") return readString(source) ?? source;
  if (param.type === "content")
    return source.startsWith("[") && source.endsWith("]")
      ? source.slice(1, -1).replace(/\\(.)/g, "$1")
      : (readString(source) ?? source);
  if (param.type === "color") return /^rgb\("(#[0-9a-fA-F]{6})"\)$/.exec(source)?.[1] ?? source;
  return source;
};

/**
 * The source for what the field holds; `null` leaves the argument out (its default), `undefined`
 * says it isn't something the parameter takes (nothing is written).
 */
export const source = (
  param: EditorParamSpec,
  value: string,
  max: number | undefined = param.max,
): string | null | undefined => {
  const checked = check(param, value, max);
  return "source" in checked ? checked.source : undefined;
};

/** Markup a text field can show and write back as it is: words, spaces, escaped characters. */
const PLAIN_KINDS = new Set(["Text", "Space", "Escape", "SmartQuote", "Shorthand", "Parbreak"]);

/**
 * Whether an argument is more than a field's plain text: a formula (`ce("H2O")`), formatting
 * (`[*two* moles]`), an equation. Typing over it would flatten it, so the form shows it read-only.
 */
export const isRich = (param: EditorParamSpec, source: string | null): boolean => {
  if (param.type === "list") {
    if (source === null || source === "none" || source === "auto") return false;
    const items = listItems(source);
    if (!items) return true;
    return items.some((item) => (param.item === "number" ? !NUMBER.test(item) : isRich(itemOf(param), item)));
  }
  if (source === null || (param.type !== "text" && param.type !== "content")) return false;
  if (source === "none" || source === "auto" || readString(source) !== null) return false;
  if (param.type === "text" || !source.startsWith("[") || !source.endsWith("]")) return true;
  const inner = source.slice(1, -1);
  return parse(inner).children.some(
    (k) =>
      !PLAIN_KINDS.has(k.kind) ||
      (k.kind === "Escape" && k.to - k.from !== 2) ||
      (k.kind === "Shorthand" && inner.slice(k.from, k.to) === "~"),
  );
};

const READ_KINDS = new Set(["Text", "Space", "Str", "Escape", "SmartQuote", "Shorthand", "MathText", "Int", "Float"]);
/** What a teacher reads in a rich argument: its words, without the Typst around them. @beta */
export const plainText = (source: string): string => {
  const text = source.startsWith("[") && source.endsWith("]") ? source.slice(1, -1) : `#${source}`;
  let out = "";
  const visit = (node: SyntaxNode) => {
    if (node.children.length) {
      for (const k of node.children) visit(k);
      return;
    }
    if (!READ_KINDS.has(node.kind)) return;
    const leaf = text.slice(node.from, node.to);
    out += node.kind === "Str" ? (readString(leaf) ?? "") : node.kind === "Escape" ? leaf.slice(1) : leaf;
  };
  visit(parse(text));
  return out.replace(/\s+/g, " ").trim();
};

/** Whether a parameter is a control on its component's bar (a choice, a yes/no, a number), not in its form. */
export const onBar = (param: EditorParamSpec): boolean =>
  param.type === "choice" || param.type === "boolean" || param.type === "number";

/** Choices with at most this many options are buttons side by side on the bar; more are a list. */
const BAR_BUTTONS = 3;

/** An option's letter on the bar, as edu's multiple choice letters them: `a` is the first. */
const letterOf = (i: number): string => (i < 26 ? String.fromCharCode(97 + i) : String(i + 1));

/** A call's positional arguments, in order (a multiple choice's options, a formula's text). */
const positionals = (component: Component): SyntaxNode[] => {
  const args = component.call.children.find((k) => k.kind === "Args");
  return args?.children.filter((k) => !NOT_ARGUMENTS.has(k.kind) && k.kind !== "Named") ?? [];
};

/** A parameter named by a number is the positional argument at that index (`0`: the first). */
const positionOf = (param: EditorParamSpec): number | null => (/^\d+$/.test(param.name) ? Number(param.name) : null);

/** A parameter's argument in the call, as Typst source; `null` when the call doesn't write it. */
const argumentIn = (state: EditorState, component: Component, param: EditorParamSpec): string | null => {
  const index = positionOf(param);
  if (index === null) return argumentOf(state, component, param.name);
  const node = positionals(component)[index];
  return node ? state.text.slice(node.from, node.to) : null;
};

/** The selection after an edit inside the component it is on or in: a selected component stays selected. */
const keep = (s: Selection, edit: TextEdit): Selection =>
  s.node
    ? {
        anchor: Math.min(s.anchor, s.head),
        head: Math.max(s.anchor, s.head) + edit.insert.length - (edit.to - edit.from),
        node: true,
      }
    : mapSelection(s, [edit]);

/**
 * A list that heads the columns of the component's rows (`columnsFrom`: a rubric's levels) set to
 * `value`: each row gets an empty cell for every column it lacks, where a caret can go, and loses
 * the empty ones past the last column. Cells with text stay (the function shows as many as it has
 * columns).
 */
const columnEdits = (
  state: EditorState,
  component: Component,
  param: EditorParamSpec,
  value: string | null,
): TextEdit[] => {
  const count = param.columnsFrom === undefined ? undefined : listItems(value ?? param.default ?? "")?.length;
  if (param.columnsFrom === undefined || !count) return [];
  const want = Math.max(param.columnsFrom + count, 2);
  const edits: TextEdit[] = [];
  for (const row of positionals(component)) {
    if (row.kind !== "Array") continue;
    const cells = row.children.filter((k) => !NOT_ARGUMENTS.has(k.kind));
    const last = cells[cells.length - 1];
    if (!last) continue;
    if (cells.length < want) {
      edits.push({ from: last.to, to: last.to, insert: `, [${EMPTY_LINE}]`.repeat(want - cells.length) });
      continue;
    }
    let keep = cells.length;
    const empty = (cell: SyntaxNode) => /^\[\s*~?\s*\]$/.test(state.text.slice(cell.from, cell.to));
    while (keep > want && empty(cells[keep - 1] as SyntaxNode)) keep--;
    if (keep < cells.length) edits.push({ from: (cells[keep - 1] as SyntaxNode).to, to: last.to, insert: "" });
  }
  return edits;
};

/**
 * Sets a parameter's argument to `value` (Typst source); `null` takes a named one out, and leaves
 * a positional one empty (`""`: the others keep their places).
 */
export const setValue =
  (component: Component, param: EditorParamSpec, value: string | null) =>
  (state: EditorState): Transaction | null => {
    const index = positionOf(param);
    if (index === null) {
      const tr = setArgument(component, param.name, value)(state);
      const cells = columnEdits(state, component, param, value);
      if (!tr || cells.length === 0) return tr;
      // The argument and the rows' cells in one step.
      const edits = [...tr.edits, ...cells].sort((a, b) => a.from - b.from);
      const s = state.selection;
      const grown = edits.reduce((d, e) => d + e.insert.length - (e.to - e.from), 0);
      return {
        edits,
        selection: s.node
          ? { anchor: Math.min(s.anchor, s.head), head: Math.max(s.anchor, s.head) + grown, node: true }
          : mapSelection(s, edits),
      };
    }
    const written = value ?? (param.type === "content" ? "[]" : '""');
    const node = positionals(component)[index];
    let edit: TextEdit;
    if (node) edit = { from: node.from, to: node.to, insert: written };
    else {
      // The first argument of a call that has none yet: after its `(`.
      const args = component.call.children.find((k) => k.kind === "Args");
      const open = args?.children.find((k) => k.kind === "LeftParen");
      if (!open || index !== 0) return null;
      const rest = args?.children.some((k) => k.kind === "Named");
      edit = { from: open.to, to: open.to, insert: rest ? `${written}, ` : written };
    }
    return { edits: [edit], selection: keep(state.selection, edit) };
  };

/**
 * A choice set to `value` where another of the component's content arguments still says the
 * chosen one's name (a callout's title, `[Note]`, of its kind `"note"`): that one follows it
 * (`[Warning]`). `null` when none does.
 */
export const followingLabel = (
  state: EditorState,
  component: Component,
  spec: ComponentSpec,
  param: EditorParamSpec,
  value: string | null,
): Transaction | null => {
  if (param.type !== "choice") return null;
  const label = (source: string | null) => param.options?.find((o) => o.value === (source ?? param.default))?.label;
  const before = label(argumentIn(state, component, param));
  const after = label(value);
  if (!before || !after || before === after) return null;
  const other = spec.params?.find(
    (p) => p.type === "content" && argumentIn(state, component, p) === `[${escapeMarkup(before)}]`,
  );
  return other ? setValue(component, other, `[${escapeMarkup(after)}]`)(state) : null;
};

/** Two transactions on the same state, of edits apart, as one: one undo step. */
const together = (state: EditorState, a: Transaction, b: Transaction): Transaction => {
  const edits = [...a.edits, ...b.edits].sort((x, y) => x.from - y.from);
  const s = state.selection;
  const grown = edits.reduce((d, e) => d + e.insert.length - (e.to - e.from), 0);
  return {
    edits,
    selection: s.node
      ? { anchor: Math.min(s.anchor, s.head), head: Math.max(s.anchor, s.head) + grown, node: true }
      : mapSelection(s, edits),
  };
};

/** A field of a component's form: a parameter, its argument, and what writes it. @beta */
export interface ComponentField {
  /** The parameter, as the component's plugin lists it. */
  readonly param: EditorParamSpec;
  /** The largest number it takes (a multiple choice's correct option: how many options it has). */
  readonly max: number | undefined;
  /** The argument's source at this render; `null` where the call doesn't write it. */
  readonly value: string | null;
  /** The argument's source now, in the editor's state (a render may be a frame behind it). */
  read(): string | null;
  /** Writes the argument (Typst source; `null` takes it out, its default), one undo step. */
  onChange(source: string | null): void;
}

/**
 * The fields of a component's form: `params` (default all its spec's), each writing its argument
 * into the call as the state has it when it writes (an edit before moved it).
 * @beta
 */
export const componentFields = (
  view: EditorView,
  component: Component,
  spec: ComponentSpec,
  params: readonly EditorParamSpec[] = spec.params ?? [],
): ComponentField[] => {
  // The component as the state has it now (an edit before moved it).
  const current = () => view.components()[0] ?? component;
  return params.map((param) => ({
    param,
    max: param.maxPositional ? positionals(component).length : param.max,
    value: argumentIn(view.state, component, param),
    read: () => argumentIn(view.state, current(), param),
    onChange: (value) => {
      const state = view.state;
      const tr = setValue(current(), param, value)(state);
      if (!tr) return;
      const follow = followingLabel(state, current(), spec, param, value);
      view.dispatch(follow ? together(state, tr, follow) : tr);
    },
  }));
};

/** A choice shown as buttons side by side on a component's bar. @beta */
export interface BarChoice {
  /** What the button says: an option's label, or a letter. */
  label: string;
  /** Its tooltip and name (`Correct option: b`). */
  title: string;
  /** What it writes. */
  source: string;
  /** Whether it is the argument's value now (the button shows pressed). */
  active: boolean;
}

/** What {@link useFieldDraft} returns. @beta */
export interface FieldDraft {
  /** What the field shows: what is being typed, else the argument as the teacher reads it. */
  readonly text: string;
  /** Why what was typed can't be written (it isn't kept: the argument is what it was), `null` while it can. */
  readonly error: string | null;
  /** What the field asks for. */
  readonly help: string | undefined;
  /** The default, `4cm (default)`, shown while the field is empty. */
  readonly placeholder: string | undefined;
  /** For the field's `onChange`: written when the parameter takes it, left while it is on the way to something it takes. */
  commit(text: string): void;
  /** For the field's `onBlur`: the field shows the argument again. */
  settle(): void;
  /** For a number field's `onKeyDown`: Up and Down step it. */
  stepKeys(event: ReactKeyboardEvent<HTMLInputElement>): void;
  /** The argument, or its default: what the page shows. */
  readonly current: string | null;
  /** More than plain text (a formula, formatting): shown as its words, read-only (typing over it would flatten it). */
  readonly rich: boolean;
  /** A rich argument's words, without the Typst around them. */
  readonly words: string;
  /** On a bar: a yes/no's, a few choices' or a correct option's buttons; `null` for another kind. */
  readonly choices: readonly BarChoice[] | null;
}

/**
 * A field's text as the teacher types it: what it writes, what it shows, and what it says when
 * what is typed isn't something the parameter takes (`2.5` columns, `31` lines of 30): the argument
 * goes back to what it was before the typing, with a line saying what fits.
 * @beta
 */
export const useFieldDraft = (field: ComponentField): FieldDraft => {
  const { param, value, read, onChange, max } = field;
  const shown = display(param, value);
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  /** Being typed in: the draft is the teacher's, and `good` what the argument was before. */
  const typing = useRef(false);
  const good = useRef<string | null>(value);
  // An undo or another change from outside: the field follows, unless it is being typed in.
  useEffect(() => {
    if (typing.current) return;
    setDraft(shown);
    setError(null);
  }, [shown]);
  const commit = (v: string) => {
    if (!typing.current) {
      typing.current = true;
      good.current = read();
    }
    setDraft(v);
    const checked = check(param, v, max);
    if ("source" in checked) {
      setError(null);
      if (checked.source !== read()) onChange(checked.source);
      return;
    }
    setError(checked.partial ? null : checked.error);
    if (!checked.partial && read() !== good.current) onChange(good.current);
  };
  const settle = () => {
    typing.current = false;
    setDraft(display(param, read()));
    setError(null);
  };
  const current = value ?? param.default ?? null;
  let help = param.help;
  if (param.type === "list")
    help ??= param.item === "number" ? "Numbers with commas between them." : "One on each line.";
  if (param.type === "length")
    help ??= `A number and a unit: cm, mm, em, pt or %. A number alone is in ${unitOf(param)}.`;
  const choices: BarChoice[] | null =
    param.type === "boolean"
      ? null
      : param.maxPositional && max !== undefined && max <= 26
        ? Array.from({ length: max }, (_, i) => ({
            label: letterOf(i),
            title: `${param.label}: ${letterOf(i)}`,
            source: String(i + 1),
            active: current === String(i + 1),
          }))
        : param.type === "choice" && (param.options?.length ?? 0) <= BAR_BUTTONS
          ? (param.options ?? []).map((o) => ({
              label: o.label,
              title: o.label,
              source: o.value,
              active: current === o.value,
            }))
          : null;
  const rich = isRich(param, value);
  return {
    text: draft,
    error,
    help,
    placeholder: param.default ? `${display(param, param.default)} (default)` : undefined,
    commit,
    settle,
    stepKeys: (e) => {
      if (param.type !== "number" || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const from = Number(decimal(draft.trim()) || param.default || param.min || 0);
      if (Number.isNaN(from)) return;
      e.preventDefault();
      let to = from + (e.key === "ArrowUp" ? 1 : -1) * (param.step ?? 1);
      if (param.min !== undefined) to = Math.max(to, param.min);
      if (max !== undefined) to = Math.min(to, max);
      commit(String(Number(to.toFixed(6))));
    },
    current,
    rich,
    words: rich ? plainText(value ?? "") : "",
    choices,
  };
};

/** Whether a number field takes whole numbers only: its `inputMode` is `numeric`, else `decimal`. @beta */
export const wholeNumbers = (param: EditorParamSpec): boolean => whole(param);

/** A form's controls, in Tab order. */
const controlsIn = (el: Element | null): HTMLElement[] => [
  ...(el?.querySelectorAll<HTMLElement>("input, select, textarea:not([readonly]), button") ?? []),
];

/** What {@link useFormKeys} returns: for the element around a form's fields. @beta */
export interface FormKeys {
  /** For the element around the form's fields. */
  readonly ref: RefObject<HTMLDivElement | null>;
  /** For that element's `onKeyDown`: Enter and Tab past the ends close the form. */
  onKeyDown(event: ReactKeyboardEvent): void;
}

/**
 * A component's form in its popover: the keyboard starts in its first field (its text selected, to
 * type over, unless `select` is false: the caret at its end), Enter in a one-line field and Tab past
 * its ends close it (`onClose`), back to the document.
 * @beta
 */
export const useFormKeys = (onClose: () => void, select = true): FormKeys => {
  const view = useReadyView();
  const ref = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens
  useLayoutEffect(() => {
    const all = controlsIn(ref.current);
    // A field before a button: one that only says what it holds (a formula) has a button first.
    const first = all.find((el) => !(el instanceof HTMLButtonElement)) ?? all[0];
    first?.focus({ preventScroll: true });
    if (first instanceof HTMLInputElement && first.type === "text") {
      if (select) first.select();
      else first.setSelectionRange(first.value.length, first.value.length);
    }
  }, []);
  const done = () => {
    onClose();
    view.focus();
  };
  return {
    ref,
    onKeyDown: (e) => {
      const target = e.target as HTMLElement;
      if (e.key === "Enter" && target instanceof HTMLInputElement) {
        e.preventDefault();
        done();
      } else if (e.key === "Tab") {
        const all = controlsIn(ref.current);
        if (target !== (e.shiftKey ? all[0] : all[all.length - 1])) return;
        e.preventDefault();
        done();
      }
    },
  };
};
