// Layer 0: cleans the raw model output before any parsing. Only touches the
// very start and end of the text, so it is O(1) per streamed chunk.

import { isHighSurrogate, type Patch } from "@typstream/core";

/** Options for {@link normalize}. */
export interface NormalizeOptions {
  /** Strip a Markdown code fence (typst or typ) around the document, and the prose before and after it. */
  unwrapFences?: "auto" | "never";
  /** The text may still grow: hold back a trailing half surrogate pair or partial fence. */
  streaming?: boolean;
}

/** What {@link normalize} returns: the cleaned text and how it maps back to the raw input. */
export interface Normalized {
  /** The raw input without what normalization removed: the text healing recognizes. */
  text: string;
  /** Changes from the raw input to `text`, sorted. */
  patches: Patch[];
}

const FENCE_OPEN = /^[ \t]*(?:\r?\n)*[ \t]*```(?:typst|typ)[ \t]*(?:\r?\n|$)/;
const FENCE_CLOSE_PARTIAL = /\r?\n[ \t]*`{1,2}$/;
/** An opening fence cut by a chunk, after a line of prose. */
const FENCE_OPEN_PARTIAL = /\n[ \t]*```(?:t|ty|typ|typs|typst)?[ \t]*$/;
/** Typst at the start of a line: a rule, a call, a heading. Not a Markdown heading (`## Notes`). */
const TYPST_LINE = /^[ \t]*(?:#(?:set|let|show|import|include)\b|#[a-z][\w.-]*[([]|=+ )/m;
/** The longest prose before a fence, in UTF-16 units: bounds the search in a document without one. */
const MAX_PREFACE = 1000;

/**
 * Where the document starts when a model says something first ("Here is your worksheet:") and then opens a `typst`
 * fence, or -1 (while streaming, also until its line ends: `typ` may become `typst`). The first backticks of the text
 * must be that fence, on a line of its own, with no Typst before it.
 */
const prefacedStart = (raw: string, start: number, streaming: boolean | undefined): number => {
  const at = raw.slice(start, start + MAX_PREFACE).indexOf("```");
  if (at < 0) return -1;
  const line = raw.lastIndexOf("\n", start + at) + 1;
  const open = line > start ? FENCE_OPEN.exec(raw.slice(line, start + at + 64)) : null;
  if (streaming && !open?.[0].endsWith("\n")) return -1;
  return open && !TYPST_LINE.test(raw.slice(start, line)) ? line + open[0].length : -1;
};

/**
 * Where the fence opened before `from` closes (at the line break before the closing one), or -1 while it is open. Runs
 * of backticks pair up as in Typst, so a raw block in the document doesn't close it. Bare backticks may also open a raw
 * block: they close the document when nothing follows them, or prose does after a blank line (at the end of the stream,
 * on the next line too). `null`: Typst or another `typst` fence follows, so the fence wasn't around the document.
 */
const fenceEnd = (raw: string, from: number, streaming: boolean | undefined): number | null => {
  let close = -1;
  let rest = 0;
  let inner = 0; // The backticks of the raw block we're in.
  for (let at = raw.indexOf("```", from); at >= 0; at = raw.indexOf("```", rest)) {
    let to = at + 3;
    while (raw[to] === "`") to++;
    rest = to;
    if (inner) {
      if (to - at >= inner) inner = 0;
      continue;
    }
    const line = raw.lastIndexOf("\n", at) + 1;
    const lineEnd = raw.indexOf("\n", to);
    const tag = raw.slice(to, lineEnd < 0 ? raw.length : lineEnd).trim();
    const alone = !raw.slice(line, at).trim();
    if (close >= 0) {
      if (alone && (tag === "typst" || tag === "typ")) return null;
      // The backticks before opened a raw block, and these close it.
      close = -1;
    } else if (to - at === 3 && alone && !tag) {
      close = line > from ? line - (raw[line - 2] === "\r" ? 2 : 1) : from;
      rest = lineEnd < 0 ? raw.length : lineEnd + 1;
    } else inner = to - at;
  }
  if (close >= 0) {
    const after = raw.slice(rest);
    if (TYPST_LINE.test(after)) return null;
    if (streaming && after.trim() && !/^[ \t]*\r?\n/.test(after)) return -1;
  }
  return close;
};

/**
 * Layer 0 of healing: strips a Markdown code fence around the document, with what a model says before and after it, and
 * a leading BOM; while streaming, holds back a trailing half surrogate pair or partial fence. Without a fence it only
 * looks at the start and end of the text.
 */
export const normalize = (raw: string, opts: NormalizeOptions = {}): Normalized => {
  let start = 0;
  let end = raw.length;
  let endReason = "";
  const patches: Patch[] = [];
  const cutStart = (to: number, reason: string): void => {
    patches.push({ original: { from: start, to }, result: { from: 0, to: 0 }, reason });
    start = to;
  };

  if (raw.charCodeAt(0) === 0xfeff) cutStart(1, "normalize:bom");

  if (opts.unwrapFences !== "never") {
    const open = FENCE_OPEN.exec(raw.slice(start));
    const from = open ? start + open[0].length : prefacedStart(raw, start, opts.streaming);
    const close = from < 0 ? null : fenceEnd(raw, from, opts.streaming);
    const partial = opts.streaming ? (from < 0 ? FENCE_OPEN_PARTIAL : FENCE_CLOSE_PARTIAL) : null;
    if (open || close !== null) {
      cutStart(from, "normalize:fence-open");
      if (close !== null && close >= 0) {
        end = close;
        endReason = "normalize:fence-close";
      }
    }
    // Only the tail can hold a partial fence; don't scan the whole document.
    const tailStart = Math.max(start, end - 64);
    const cut = end === raw.length && partial?.exec(raw.slice(tailStart));
    if (
      cut &&
      (from >= 0 ||
        (end - start <= MAX_PREFACE &&
          raw.indexOf("```", start) > tailStart + cut.index &&
          !TYPST_LINE.test(raw.slice(start))))
    ) {
      end = tailStart + cut.index;
      endReason = from < 0 ? "normalize:hold-back" : "normalize:fence-close";
    }
  }

  if (opts.streaming && end > start && isHighSurrogate(raw.charCodeAt(end - 1))) {
    end--;
    endReason ||= "normalize:hold-back";
  }

  if (end < raw.length) {
    const from = end - start;
    patches.push({
      original: { from: end, to: raw.length },
      result: { from, to: from },
      reason: endReason,
    });
  }
  return { text: raw.slice(start, end), patches };
};
