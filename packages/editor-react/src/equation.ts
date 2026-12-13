// An equation's field: the selected equation's formula, typed as a teacher says it, under it on the
// page. What is typed goes onto the page when it is a formula the page can show: an unfinished one (an
// open bracket, a word half typed) waits in the field, and the page keeps the last one that worked.
// Words math doesn't know are set as text (quoted) or as the letters they multiply.

import { type EditorView, mapSelection } from "@typstream/editor-core";
import { hasErrors, parse } from "@typstream/syntax";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useReadyView } from "./context";
import { useEditorFrame, usePlacement } from "./hooks";
import { SEL } from "./keys";
import { paneOf, placePopover, unionOf } from "./place";

/** Keys for what is hard to type in a formula, as Typst's math writes it. @beta */
export const MATH_KEYS: readonly { label: string; insert: string; title: string }[] = [
  { label: "a/b", insert: "(a)/(b)", title: "Fraction" },
  { label: "√", insert: "sqrt(x)", title: "Square root" },
  { label: "xⁿ", insert: "x^(n)", title: "Power" },
  { label: "xₙ", insert: "x_(n)", title: "Subscript" },
  { label: "π", insert: "pi", title: "Pi" },
  { label: "θ", insert: "theta", title: "Theta" },
  { label: "α", insert: "alpha", title: "Alpha" },
  { label: "×", insert: "times", title: "Times" },
  { label: "÷", insert: "div", title: "Divided by" },
  { label: "±", insert: "plus.minus", title: "Plus or minus" },
  { label: "≤", insert: "<=", title: "Less or equal" },
  { label: "≥", insert: ">=", title: "Greater or equal" },
  { label: "≠", insert: "!=", title: "Not equal" },
  { label: "∞", insert: "infinity", title: "Infinity" },
  { label: "∑", insert: "sum_(i=1)^n", title: "Sum" },
  { label: "∫", insert: "integral_a^b", title: "Integral" },
  { label: "°", insert: "degree", title: "Degrees" },
  { label: "→", insert: "->", title: "Arrow" },
];

/**
 * Words math knows, shown on the page as soon as they are typed. Any other word waits for what
 * comes after it: `sq` on the way to `sqrt(2)` isn't one, and would be an error on the page.
 */
const MATH_WORDS = new Set(
  (
    "pi theta alpha beta gamma delta epsilon lambda mu sigma omega phi rho tau times div dot plus.minus infinity " +
    "sum integral degree sqrt root frac sin cos tan log ln lim max min mod vec abs binom approx angle"
  ).split(" "),
);

/**
 * Words the compiler didn't know in math: written as text or letters when they are typed again,
 * before it says so. And `at`, which it knows as @: no formula means that (`v = u + at`).
 */
const UNKNOWN_WORDS = new Set<string>(["at"]);

const UNKNOWN = /unknown variable: ([\p{L}_][\p{L}\p{N}_-]*)/u;

/**
 * Where a word of math starts: not in a longer one (`x2ab` is one word; in `2ab`, `ab` is), not
 * after a quote, and not as a symbol's part (`plus.minus`; `x.foo` is `x`, a dot and `foo`).
 */
const WORD_START = '(?<!\\p{L}\\p{N}*|"|[\\p{L}\\p{N}]{2}\\.)';
/** Where it ends: `_` and `^` end a word (`CO_2` is `CO` with a subscript), letters and digits don't. */
const WORD_END = '(?![\\p{L}\\p{N}"])';
const QUOTED = '"(?:[^"\\\\]|\\\\.)*"';

/**
 * Short words that are text, not letters multiplied: units, the words of a sentence, and the
 * molecules whose letters are both capitals.
 */
const SHORT_TEXT = new Set(
  (
    "km cm mm dm kg mg ml ms hr ft lb oz yd mi if is of to on so no vs CO NO OH HF CN SO PO NH CH " +
    "mph kph rpm pts hrs yrs lbs cms kms nth gcf hcf"
  ).split(" "),
);

/**
 * How a word math doesn't know is written. Letters a formula multiplies are set apart, as Typst
 * wants them (`mx` of `y = mx + b`, `IR`, `mgh`: two letters of one case, or three without a
 * vowel; `x2` is `x 2`); anything else is text, in quotes (`speed`, `km`, `Na`).
 */
const written = (word: string): string => {
  const numbered = /^([A-Za-z])(\d+)$/.exec(word);
  if (numbered) return `${numbered[1]} ${numbered[2]}`;
  const letters = /^([a-z]{2}|[A-Z]{2})$/.test(word) || (/^[A-Za-z]{3}$/.test(word) && !/[aeiou]/i.test(word));
  return letters && !SHORT_TEXT.has(word) ? [...word].join(" ") : `"${word}"`;
};

/**
 * `math` with the words the compiler doesn't know in math (`unknown variable: area`) written so
 * that it does: as text, quoted (`area = length times width` → `"area" = "length" times "width"`),
 * or as the letters they multiply (`2mx + b` → `2m x + b`). The word being typed waits. `done` is
 * `true` once typing is over (every word is written), `false` while it goes on at the end, or the
 * caret's offset in `math` (the word there waits).
 * @beta
 */
export const quoteUnknown = (math: string, errors: readonly string[], done: boolean | number): string => {
  const caret = typeof done === "number" ? done : done ? -1 : math.length;
  let out = math;
  let at = caret;
  for (const message of errors) {
    const word = UNKNOWN.exec(message)?.[1];
    if (!word || word.length < 2) continue;
    // What is in quotes already is text: matched first, and left as it is.
    const bare = new RegExp(`${QUOTED}|${WORD_START}${word}${WORD_END}`, "gu");
    const as = written(word);
    let shift = 0;
    out = out.replace(bare, (m: string, start: number) => {
      const end = start + m.length;
      // The word the caret is in or just after is still being typed.
      if (m !== word || (at > start && at <= end)) return m;
      if (end <= at) shift += as.length - word.length;
      return as;
    });
    at += shift;
  }
  return out;
};

/** Whether `word` is still in `math` as math, outside its quoted text: it couldn't be written as text. */
const stillBare = (math: string, word: string): boolean =>
  new RegExp(`${WORD_START}${word}${WORD_END}`, "u").test(math.replace(new RegExp(QUOTED, "g"), '""'));

/**
 * The word being typed at `caret` that math may not know yet (`sq` of `sqrt`) and where it is;
 * `null` for none.
 */
const typedWord = (math: string, caret: number): { word: string; from: number; to: number } | null => {
  const before = /[\p{L}][\p{L}\p{N}.]*$/u.exec(math.slice(0, caret))?.[0] ?? "";
  if (before === "" || math[caret - before.length - 1] === '"') return null;
  const word = before + (/^[\p{L}\p{N}.]*/u.exec(math.slice(caret))?.[0] ?? "");
  if (word.length < 2 || MATH_WORDS.has(word)) return null;
  return { word, from: caret - before.length, to: caret - before.length + word.length };
};

/**
 * `math` as the page shows it while the word at `caret` is being typed: that word as it would be
 * written if it ended there (text, or letters apart), until it is one math knows (`sq`, `sqr`, then
 * `sqrt` is the root), so the page has neither an error nor a formula without it.
 * @beta
 */
export const whileTyping = (math: string, caret: number): string => {
  const typed = typedWord(math, caret);
  return typed ? `${math.slice(0, typed.from)}${written(typed.word)}${math.slice(typed.to)}` : math;
};

/** Why a formula can't go on the page as it is, for the teacher; `null` when it can. @beta */
export const formulaProblem = (math: string): string | null => {
  // LaTeX, which Typst's math isn't: `\frac{1}{2}` would be an error about "rac".
  if (/\\[A-Za-z]/.test(math)) return "No backslashes here: write a/b for a fraction, sqrt(x) for a root.";
  if (!hasErrors(parse(`$${math.trim()}$`))) return null;
  const bare = math.replace(/\\.|"(?:[^"\\]|\\.)*"/g, "");
  if (bare.includes('"')) return "A quote isn't closed.";
  const open = (bare.match(/[([{]/g)?.length ?? 0) - (bare.match(/[)\]}]/g)?.length ?? 0);
  if (open > 0) return "A bracket isn't closed.";
  return "Something is missing at the end.";
};

/** What the compiler said about a formula, as the panel says it. */
const explain = (error: string): string => {
  if (/missing argument/.test(error)) return "Something is missing inside the brackets.";
  if (/unexpected argument/.test(error)) return "There is one thing too many inside the brackets.";
  if (UNKNOWN.test(error)) return 'A word here isn\'t one math knows. Put it in "quotes" to show it as text.';
  return "This formula can't be shown as it is.";
};

/** The equation selected (`$…$` as a node), its formula and whether it is set on its own line. */
const equationAt = (view: EditorView): { from: number; to: number; math: string; display: boolean } | null => {
  const { selection, text } = { selection: view.state.selection, text: view.state.text };
  if (!selection.node) return null;
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const src = text.slice(from, to);
  if (!src.startsWith("$") || !src.endsWith("$") || src.length < 2) return null;
  const inner = src.slice(1, -1);
  return { from, to, math: inner.trim(), display: /^\s/.test(inner) && /\s$/.test(inner) };
};

const equationSource = (math: string, display: boolean): string =>
  display ? `$ ${math.trim()} $` : `$${math.trim()}$`;

/** What the panel keeps about the equation it is open on, between renders. */
interface EquationSession {
  key: string | null;
  /** Where the equation is, and its source, as last seen. */
  from: number;
  src: string;
  /** The formula the document has, as the panel last wrote or read it. */
  wrote: string;
  /** The field's text now (the render's may be a keystroke behind). */
  draft: string;
  /** The document's errors when the panel opened: not this formula's. */
  baseline: readonly string[];
  /** The last formula the page showed without a new error, to go back to. */
  good: string | null;
  /** A draft the compiler refused: not written again. */
  rejected: string | null;
  /** The field's own undo: drafts before and after this one. */
  past: string[];
  future: string[];
  stamp: number;
  /** The field's undo or redo was used: past its ends there is nothing, not the document's. */
  stepped: boolean;
  /** The panel's left edge, kept while it is open (the equation moves as it is typed). */
  left: number | null;
  /** The caret to put in the field once it shows the draft. */
  caret: number | null;
  /** The field wants the keyboard (a new equation), its text selected. */
  select: boolean;
  /** The keyboard is in the panel. */
  focused: boolean;
}

/** How long a burst of typing in the field is one undo step (ms between keys). */
const BURST_MS = 700;

/** What {@link useEquationField} returns. @beta */
export interface EquationField {
  /** Whether an equation is selected: the field shows. */
  readonly open: boolean;
  /** Whether the equation is set on its own line (`$ x $`, not `$x$`). */
  readonly display: boolean;
  /** The formula in the field. */
  readonly draft: string;
  /** For the field's `onChange`: the formula as typed, the caret where it is. */
  type(text: string, caret: number): void;
  /** For the field's `onKeyDown`: Escape and Enter close it, its own undo and redo. */
  onKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void;
  /** What is wrong, to say as an alert; `null` when nothing is. */
  readonly alert: string | null;
  /** What to say under the field when nothing is wrong. */
  readonly hint: string;
  /** Puts a key's text at the field's caret (`MATH_KEYS`). */
  insertKey(insert: string): void;
  /** Sets the equation on its own line, or in the text. */
  setDisplay(display: boolean): void;
  /**
   * Leaves the equation, the caret after it. `insist` (Done, Enter) stays on a formula the page can't
   * show, saying why; without it (Escape) the page keeps the last formula it could show.
   */
  close(insist: boolean): void;
  /** For the field: a textarea. */
  readonly fieldRef: RefObject<HTMLTextAreaElement | null>;
  /** For the panel around it: measured to be placed. */
  readonly panelRef: RefObject<HTMLDivElement | null>;
  /** Where the panel goes (fixed): under the equation, at the place it had when it opened. */
  readonly style: CSSProperties;
  /** For the panel's `onFocus` and `onBlur`: whether the keyboard is in it. */
  onFocus(): void;
  /** For the panel's `onBlur`: the keyboard left it. */
  onBlur(): void;
}

/**
 * The selected equation's field. While the equation is selected and the keyboard is on the page,
 * what is typed goes into its formula (the page can't take math); Enter opens the field; Backspace and
 * Delete still delete the equation. A click elsewhere is done with the formula, as Escape is.
 * @beta
 */
export const useEquationField = (): EquationField => {
  const view = useReadyView();
  useEditorFrame(view);
  const eq = equationAt(view);
  const [draft, setDraft] = useState(eq?.math ?? "");
  /** What is wrong, said when Done is asked for or the compiler refused the formula. */
  const [message, setMessage] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const key = eq ? `${eq.from}` : null;
  const s = useRef<EquationSession>({
    key: null,
    from: 0,
    src: "",
    wrote: "",
    draft: "",
    baseline: [],
    good: null,
    rejected: null,
    past: [],
    future: [],
    stamp: 0,
    stepped: false,
    left: null,
    caret: null,
    select: false,
    focused: false,
  }).current;
  /** An equation the panel left, whose last word the compiler hasn't seen yet. */
  const pending = useRef<{ from: number; src: string; until: number } | null>(null);
  const lastText = useRef(view.state.text);

  /** Writes a formula into the document, if it parses; the equation stays selected. */
  const edit = (math: string, display: boolean) => {
    // The equation as the state has it now: a write before this one may have moved its end.
    const now = equationAt(view);
    if (!now) return;
    const src = equationSource(math, display);
    if (hasErrors(parse(src))) return;
    s.wrote = math.trim();
    if (view.state.text.slice(now.from, now.to) === src) return;
    view.dispatch({
      edits: [{ from: now.from, to: now.to, insert: src }],
      selection: { anchor: now.from, head: now.from + src.length, node: true },
    });
  };

  /**
   * The field's formula becomes `next`, and the page's too when it can show it: not while a
   * bracket is open. A word being typed at `caret` is text on the page until it is finished
   * (`force` writes it as it is: a key's `pi`).
   */
  const set = (
    next: string,
    o: { caret?: number; force?: boolean; step?: boolean; burst?: boolean; display?: boolean } = {},
  ) => {
    let caret = o.caret ?? next.length;
    // Words known to be unknown are text: quoted before the compiler has to say so again.
    const known = [...UNKNOWN_WORDS].map((w) => `unknown variable: ${w}`);
    const quoted = quoteUnknown(next, known, caret);
    if (quoted !== next) {
      caret = quoteUnknown(next.slice(0, caret), known, caret).length;
      s.caret = caret;
    }
    if (o.step !== false && quoted !== s.draft) {
      const now = Date.now();
      if (o.burst === false || now - s.stamp > BURST_MS) s.past.push(s.draft);
      if (s.past.length > 100) s.past.shift();
      s.stamp = o.burst === false ? 0 : now;
      s.future = [];
    }
    s.draft = quoted;
    s.rejected = null;
    setDraft(quoted);
    setMessage(null);
    if (quoted.trim() === "" || formulaProblem(quoted)) return;
    edit(o.force ? quoted : whileTyping(quoted, caret), o.display ?? equationAt(view)?.display ?? false);
  };

  /**
   * The field's Undo and Redo: its own drafts. With none (nothing typed here yet) the document's;
   * but not past the ends of its own, where the document's would bring back what it just undid.
   */
  const step = (from: string[], to: string[], fallback: () => void) => {
    const next = from.pop();
    if (next === undefined) {
      if (!s.stepped && to.length === 0) fallback();
      return;
    }
    to.push(s.draft);
    s.stamp = 0;
    s.stepped = true;
    set(next, { step: false });
  };

  /**
   * Leaves the equation, the caret after it. `insist` (Done, Enter) stays on a formula the page
   * can't show, saying why; without it (Escape, a click on the page) the page keeps the last
   * formula it could show.
   */
  const close = (insist: boolean, focus = true) => {
    const open = equationAt(view);
    if (!open) return;
    const text = s.draft;
    if (text.trim() !== "") {
      const problem = formulaProblem(text) ?? (text === s.rejected ? (message ?? explain("")) : null);
      if (problem && insist) {
        setMessage(problem);
        field.current?.focus();
        return;
      }
      // The last word too, now that typing is over. A formula nothing was typed into stays as it is.
      if (!problem && text.trim() !== s.wrote)
        edit(
          quoteUnknown(text, [...view.errors, ...[...UNKNOWN_WORDS].map((w) => `unknown variable: ${w}`)], true),
          open.display,
        );
    }
    // The equation as it is now: a word just quoted made it longer.
    const now = equationAt(view) ?? open;
    s.key = null;
    // An equation left empty shows nothing: it goes, rather than staying in the source as `$ $`.
    if (text.trim() === "")
      view.dispatch({
        edits: [{ from: now.from, to: now.to, insert: "" }],
        selection: { anchor: now.from, head: now.from },
      });
    else {
      pending.current = { from: now.from, src: view.state.text.slice(now.from, now.to), until: Date.now() + 5000 };
      view.select({ anchor: now.to, head: now.to });
    }
    if (focus) view.focus();
  };

  /**
   * The selection left the equation some other way (an arrow key, a click the view took): what
   * the field held goes onto the page as Done would put it, where the equation still is.
   */
  const leave = () => {
    const { from, src, wrote } = s;
    const text = s.draft;
    s.key = null;
    const state = view.state;
    if (state.text.slice(from, from + src.length) !== src) return;
    const display = /^\$\s/.test(src) && /\s\$$/.test(src);
    let insert = src;
    if (text.trim() === "") insert = "";
    else if (text.trim() !== wrote && text !== s.rejected && !formulaProblem(text))
      insert = equationSource(text, display);
    if (insert !== src) {
      const change = { from, to: from + src.length, insert };
      view.dispatch({ edits: [change], selection: mapSelection(state.selection, [change]) });
    }
    if (insert !== "") pending.current = { from, src: insert, until: Date.now() + 5000 };
    if (s.focused) view.focus();
  };

  // The session: another equation, or this one changed from outside, and the field follows.
  useLayoutEffect(() => {
    const before = lastText.current;
    const text = view.state.text;
    lastText.current = text;
    if (!eq || s.key !== key) {
      if (s.key !== null) leave();
      if (!eq) return;
      Object.assign(s, { key, wrote: eq.math, draft: eq.math, baseline: view.errors, good: null, rejected: null });
      Object.assign(s, { past: [], future: [], stamp: 0, stepped: false, left: null, caret: null });
      // A new equation (this change put it there): the keyboard goes to its formula, the sample
      // selected, so what is typed replaces it. One the caret came to keeps the keys on the page.
      s.select = eq.math === "x" && before !== text && before.slice(eq.from, eq.to) !== text.slice(eq.from, eq.to);
      setDraft(eq.math);
      setMessage(null);
    } else if (eq.math !== s.wrote) {
      // Changed from outside (Undo): the field shows what the document has, not what it held.
      Object.assign(s, { wrote: eq.math, draft: eq.math, rejected: null, past: [], future: [], stamp: 0 });
      s.stepped = false;
      setDraft(eq.math);
      setMessage(null);
    }
    s.from = eq.from;
    s.src = text.slice(eq.from, eq.to);
  });
  // The keyboard and the caret the session asked for, once the field shows its draft.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || el.value !== s.draft) return;
    if (s.select) {
      s.select = false;
      el.focus({ preventScroll: true });
      el.select();
    } else if (s.caret !== null) el.setSelectionRange(s.caret, s.caret);
    s.caret = null;
  });

  // What the compiler says about the formula. A word it doesn't know in math (`area`, `length`) is
  // set as text, quoted: the compiler says which words those are, so `pi`, `sin` and `times` stay
  // math. Anything else it refuses doesn't stay on the page: the last formula that worked does.
  const errors = view.errors;
  const laidOut = view.laidOut;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on what the compiler said, for this render's draft
  useEffect(() => {
    for (const e of errors) {
      const word = UNKNOWN.exec(e)?.[1];
      if (word && word.length > 1) UNKNOWN_WORDS.add(word);
    }
    const left = pending.current;
    if (left && !eq) {
      const inner = left.src.slice(1, -1);
      if (Date.now() > left.until || view.state.text.slice(left.from, left.from + left.src.length) !== left.src)
        pending.current = null;
      else {
        const fixed = quoteUnknown(inner.trim(), errors, true);
        if (fixed !== inner.trim()) {
          const insert = equationSource(fixed, /^\s/.test(inner) && /\s$/.test(inner));
          // The compiler names the first word it doesn't know: the next is waited for as this one was.
          pending.current = { from: left.from, src: insert, until: Date.now() + 5000 };
          const change = { from: left.from, to: left.from + left.src.length, insert };
          view.dispatch({ edits: [change], selection: mapSelection(view.state.selection, [change]) });
        }
      }
    }
    if (!eq || s.key !== key || draft !== s.draft) return;
    const el = field.current;
    const caret = el && document.activeElement === el ? el.selectionStart : draft.length;
    // Only words typed to their end: `le` of `length` being typed isn't one.
    const fixed = quoteUnknown(draft, errors, caret);
    if (fixed !== draft) {
      // The caret stays after what it was after.
      const at = quoteUnknown(draft.slice(0, caret), errors, caret).length;
      set(fixed, { step: false, caret: at });
      s.caret = at;
      return;
    }
    if (!laidOut || eq.math !== s.wrote) return;
    // A word math doesn't know is quoted above; one that is still there (quoting couldn't reach it) is refused.
    const fresh = errors.filter((e) => {
      if (s.baseline.includes(e)) return false;
      const word = UNKNOWN.exec(e)?.[1];
      return !word || stillBare(draft, word);
    });
    if (fresh.length === 0) {
      if (errors.every((e) => s.baseline.includes(e))) s.good = eq.math;
      return;
    }
    s.rejected = draft;
    setMessage(explain(fresh[0] ?? ""));
    if (s.good !== null && s.good !== eq.math) edit(s.good, eq.display);
  }, [errors.join("\n"), key, draft, laidOut]);

  // With the equation selected and the keyboard on the page, what is typed goes into its formula
  // (the page can't take math): keys, and text that comes without one (an input method, the
  // character picker, a paste). Enter opens the field; Backspace and Delete still delete the equation.
  const live = useRef({ set, close });
  live.current = { set, close };
  useEffect(() => {
    if (key === null) return;
    const el = view.element;
    // Not the panel's own, and not once the equation was left (Done, then the next key before the
    // panel is gone): those are the document's.
    const own = (e: Event) => !equationAt(view) || (e.target instanceof Node && panel.current?.contains(e.target));
    const toField = () =>
      requestAnimationFrame(() => {
        const input = field.current;
        input?.focus({ preventScroll: true });
        input?.setSelectionRange(s.draft.length, s.draft.length);
      });
    const type = (text: string) => {
      // A new equation's sample `x` is replaced by what is typed.
      live.current.set(s.draft === "x" ? text : s.draft + text);
      toField();
    };
    const take = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onKey = (e: KeyboardEvent) => {
      if (own(e) || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key.length !== 1 && e.key !== "Enter") return;
      take(e);
      if (e.key === "Enter") toField();
      else type(e.key);
    };
    const onBeforeInput = (e: InputEvent) => {
      if (own(e) || e.isComposing || !e.data || !e.inputType.startsWith("insert")) return;
      take(e);
      type(e.data);
    };
    // A composition is the formula's from its start: the page never sees it.
    const onComposition = (e: CompositionEvent) => {
      if (own(e)) return;
      e.stopPropagation();
      if (e.type !== "compositionend") return;
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) e.target.value = "";
      if (e.data) type(e.data);
    };
    const onInput = (e: Event) => {
      if (!own(e) && (e as InputEvent).isComposing) e.stopPropagation();
    };
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain").replace(/\s+/g, " ").trim();
      if (own(e) || !text) return;
      take(e);
      type(text);
    };
    // A click anywhere else is done with the formula, as Escape is; the click then does its own.
    const onDown = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest(`${SEL.chrome}, ${SEL.toolbar}`)) return;
      live.current.close(false, false);
    };
    el.addEventListener("keydown", onKey, true);
    el.addEventListener("beforeinput", onBeforeInput, true);
    el.addEventListener("compositionstart", onComposition, true);
    el.addEventListener("compositionupdate", onComposition, true);
    el.addEventListener("compositionend", onComposition, true);
    el.addEventListener("input", onInput, true);
    el.addEventListener("paste", onPaste, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      el.removeEventListener("keydown", onKey, true);
      el.removeEventListener("beforeinput", onBeforeInput, true);
      el.removeEventListener("compositionstart", onComposition, true);
      el.removeEventListener("compositionupdate", onComposition, true);
      el.removeEventListener("compositionend", onComposition, true);
      el.removeEventListener("input", onInput, true);
      el.removeEventListener("paste", onPaste, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, [key, view, s]);

  const placed = usePlacement(() => {
    const el = panel.current;
    if (!eq || !el) return null;
    const box = unionOf(view.boxesOf(eq.from, eq.to));
    // Between a change and its layout the equation has no box yet: the panel stays where it was.
    if (!box && !view.laidOut) return undefined;
    const pane = paneOf(view);
    // An equation the page can't show (an error where it would be) has no box: at the pane's corner.
    if (!box) return { left: pane.left + 12, top: pane.top + 12 };
    // Under the equation, at the place it had when the panel opened: it moves as it is typed, and
    // across the page when it goes on its own line, and the panel doesn't jump after it.
    s.left ??= box.left;
    return placePopover({ ...box, left: s.left }, { width: el.offsetWidth, height: el.offsetHeight }, pane);
  });
  const problem = draft.trim() === "" ? null : formulaProblem(draft);
  // An equation that came with an error is said to have one, until it is changed.
  const broken = !!eq && placed !== null && laidOut && draft === eq.math && view.boxesOf(eq.from, eq.to).length === 0;
  const alert =
    message ??
    (problem?.startsWith("No backslashes") ? problem : null) ??
    (broken ? "The page can't show this formula. Change it here, or delete it." : null);
  const insertKey = (insert: string) => {
    const el = field.current;
    const at = el ? el.selectionStart : draft.length;
    const end = el ? el.selectionEnd : draft.length;
    const sep = at > 0 && /\w$/.test(draft.slice(0, at)) && /^\w/.test(insert) ? " " : "";
    const caret = at + sep.length + insert.length;
    set(draft.slice(0, at) + sep + insert + draft.slice(end), { caret, force: true, burst: false });
    s.caret ??= caret;
    el?.focus();
  };
  const toggle = (display: boolean) => {
    // The formula the page has moves, when the field's can't go there yet.
    if (draft.trim() !== "" && !formulaProblem(draft) && draft !== s.rejected) edit(draft, display);
    else edit(s.wrote, display);
    // The keyboard back in the formula: a space typed next is the formula's, not the box's.
    field.current?.focus();
  };
  return {
    open: !!eq,
    display: eq?.display ?? false,
    draft,
    type: (text, caret) => set(text, { caret }),
    onKeyDown: (e) => {
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      const k = e.key.toLowerCase();
      if (e.key === "Escape") close(false);
      else if (e.key === "Enter" && !e.shiftKey) close(true);
      else if (mod && k === "z" && !e.shiftKey) step(s.past, s.future, () => view.undo());
      else if (mod && (k === "y" || k === "z")) step(s.future, s.past, () => view.redo());
      else return;
      e.preventDefault();
    },
    alert,
    hint: problem
      ? "Not finished yet: the page shows the formula as it was."
      : "Write it as you would say it: x^2, a/b, sqrt(x), pi.",
    insertKey,
    setDisplay: toggle,
    close: (insist) => close(insist),
    fieldRef: field,
    panelRef: panel,
    style: placed
      ? { position: "fixed", left: placed.left, top: placed.top }
      : { position: "fixed", left: 0, top: 0, opacity: 0, pointerEvents: "none" },
    onFocus: () => {
      s.focused = true;
    },
    onBlur: () => {
      s.focused = false;
    },
  };
};
