// Healing pipeline: normalize → recognize (incrementally) → repair the tail
// (cut incomplete constructs, close open ones, verify) → lint settled text.

import {
  applyEdit,
  diffEdit,
  type HealHandler,
  isFreeLayout,
  mapPosition,
  type Patch,
  type Range,
  SourceMap,
  type TextEdit,
} from "@typstream/core";
import { isWhitespace } from "./chars";
import {
  fixChanges,
  type LintFinding,
  type LintRuleId,
  type LintSeverity,
  lint,
  modeAt,
  type TextChange,
} from "./lint";
import { normalize } from "./normalize";
import {
  beforeCheckpoint,
  type Checkpoint,
  effectiveRequirements,
  type FrameKind,
  type LintEvent,
  type ModeSpan,
  type Recognition,
  type Requirement,
  recognize,
  type SyntaxIssue,
} from "./recognizer";

// The handler contract is part of the plugin contract, so it lives in core.
export type { HealHandler, HealHandlerContext } from "@typstream/core";

/** Options for {@link heal} and {@link createHealer}. */
export interface HealOptions {
  /** The document is complete: no tail repair; lint everything. */
  final?: boolean;
  /** Drop a set/show/import/include rule entirely while it is incomplete (default true). */
  dropIncompleteRules?: boolean;
  /** Per-rule overrides of {@link DEFAULT_LINT}: a severity, or `true` for `fix` and `false` for `off`. */
  lint?: Partial<Record<LintRuleId, LintSeverity | boolean>>;
  /** Strip a Markdown code fence (typst or typ) around the whole output (default "auto"). */
  unwrapFences?: "auto" | "never";
  /**
   * Heal only text written into `[from, to)` of an existing document (AI edits): the text after
   * it is settled, and is linted as it would be on its own. Ignored with `final`. Keep it
   * block-aligned, the case healing is tested on: from the start of a top-level block
   * ({@link blockStarts}) to the end of a block's text, so that the text after it starts with
   * the blank line between blocks (or the range ends the document). Otherwise, while the range
   * is written, its last line runs into the next block's first (a heading would turn into text).
   */
  streamingRange?: Range | null;
  /** Product-specific fixes (a plugin's `heal.handlers`): `settled` ones run with lint, `output` ones on `source`. */
  handlers?: HealHandler[];
}

/** A construct open at the end of the input that tail repair closed in `source` (none in final mode). */
export interface OpenFrame {
  /** What kind of construct it is, e.g. `content` for a `[…]` block or `math` for an equation. */
  frame: FrameKind;
  /** Input offset of the opening delimiter. */
  open: number;
}

/** What healing returns: a source that parses, how it maps to the input, and what was fixed or is still wrong. */
export interface HealResult {
  /** Source to compile. */
  source: string;
  /** Text before this source offset is settled: appending can't change how it parses. */
  stableOffset: number;
  /**
   * With a streaming range, where the untouched text after it starts in `source`: settled too,
   * and healed as it is on its own (lint fixes included), so it shows as it did before the
   * range was written. `null` without a streaming range, and in final mode.
   */
  suffixOffset: number | null;
  /** Maps positions between the input and `source`. */
  map: {
    toSource(inputPos: number): number;
    /** `assoc` -1 maps a position at removed input text to before it (default: after). */
    toInput(sourcePos: number, assoc?: 1 | -1): number;
  };
  /** Changes from the normalized input to `source` (lint fixes, tail repair, output handlers). */
  patches: Patch[];
  /** Constructs still open at the end of the input, innermost first (e.g. "writing a table…"). */
  openFrames: OpenFrame[];
  /**
   * Lint rules' and `settled` handlers' findings on settled text (all of it in final mode), as input offsets.
   * `fix` findings are already applied to `source`.
   */
  findings: LintFinding[];
  /** Syntax errors healing could not fix (input offsets). */
  errors: SyntaxIssue[];
}

/** Mutable recognition of a whole text, updated in place on edits. */
export interface State {
  checkpoints: Checkpoint[];
  errors: SyntaxIssue[];
  events: LintEvent[];
  modes: ModeSpan[];
  requirements: Requirement[];
  lastTokenStart: number;
}

const recognizeOpts = (opts: HealOptions) => ({ dropIncompleteRules: opts.dropIncompleteRules !== false });

/** Last checkpoint strictly before `pos`. */
const checkpointBefore = (cps: readonly Checkpoint[], pos: number): Checkpoint | undefined => {
  let lo = 0;
  let hi = cps.length - 1;
  let found: Checkpoint | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cp = cps[mid] as Checkpoint;
    if (cp.offset < pos) {
      found = cp;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
};

// `fullState` and `updateState` are exported for tests only; index.ts doesn't re-export them.
export const fullState = (text: string, opts: HealOptions): State => {
  const r = recognize(text, undefined, recognizeOpts(opts));
  return { ...r };
};

/** What `updateState` re-recognized. */
export interface Update {
  /** Recognition resumed here. */
  from: number;
  /** It resynchronized here (new-text offset): the old state after `to - delta` was reused, shifted. */
  to: number | null;
  /** Length change of the edit. */
  delta: number;
}

/** Splits off the elements at or after `at`. Positions are ascending across root checkpoints. */
const splitAt = <T>(xs: T[], at: number, pos: (x: T) => number): T[] => {
  let n = xs.length;
  while (n > 0 && pos(xs[n - 1] as T) >= at) n--;
  return xs.splice(n);
};

const eventPos = (e: LintEvent): number => ("at" in e ? e.at : e.start);

/** An error the block before the checkpoint at `at` reported there (`beforeCheckpoint`). */
const reportedBefore = (e: SyntaxIssue, at: number): boolean => e.start === at && beforeCheckpoint.has(e);

const pushMode = (modes: ModeSpan[], m: ModeSpan): void => {
  const last = modes[modes.length - 1];
  if (!last || last.mode !== m.mode) modes.push(m);
};

/** Number of checkpoints before `pos`. */
const countBefore = (cps: readonly Checkpoint[], pos: number): number => {
  let lo = 0;
  let hi = cps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((cps[mid] as Checkpoint).offset < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/**
 * Re-recognizes `text` after `edit`, resuming at a checkpoint before it and
 * stopping as soon as recognition is back in step with the old state (PLAN.md
 * §5.2): at a root checkpoint past the edit whose shifted offset and nesting
 * match an old one. Recognition from a checkpoint depends only on the text from
 * there on, which the edit didn't touch, so the rest of the old state is
 * reused, shifted by the edit's length change.
 */
export const updateState = (state: State, text: string, edit: TextEdit, opts: HealOptions): Update => {
  const delta = edit.insert.length - (edit.to - edit.from);
  const old = state.checkpoints;
  // Whether a position is a checkpoint depends on the token there, and the
  // lexer may read up to the end of its line to find where it ends (`#\n*`
  // + `/*` makes the `*` a `*/` that the `#` takes). So resume at the last
  // checkpoint whose following one is still at or before the edit.
  const cp = old[countBefore(old, edit.from + 1) - 2] ?? { offset: 0, nesting: 0 };
  const editEnd = edit.from + edit.insert.length;
  // Old checkpoints are matched in order, so the search only moves forward.
  let next = countBefore(old, edit.to);
  // The lexer looks back from a token (`column()` to the line start, keywords
  // two characters), so the first checkpoint past the edit, whose line may
  // start inside it, isn't a resync point; the next one's line can't.
  let pastEdit = false;
  const stopAt = (c: Checkpoint): boolean => {
    if (c.offset < editEnd) return false;
    if (!pastEdit) {
      pastEdit = true;
      return false;
    }
    const at = c.offset - delta;
    while (next < old.length && (old[next] as Checkpoint).offset < at) next++;
    const o = old[next];
    return o !== undefined && o.offset === at && o.nesting === c.nesting;
  };
  const r = recognize(text, cp, { ...recognizeOpts(opts), stopAt });

  // Old state after the resync point, in new-text offsets. The state owns these objects.
  const resync = r.stoppedAt ?? null;
  const oldAt = resync === null ? Number.POSITIVE_INFINITY : resync - delta;
  const resyncMode = resync === null ? null : modeAt(state.modes, oldAt);
  const cps = splitAt(state.checkpoints, oldAt, (c) => c.offset);
  // Errors the block before the resync point reported at it: recognition re-reported them.
  const errors = splitAt(state.errors, oldAt, (e) => e.start).filter((e) => !reportedBefore(e, oldAt));
  const events = splitAt(state.events, oldAt, eventPos);
  const modes = splitAt(state.modes, oldAt, (m) => m.at);
  if (delta !== 0) {
    for (const c of cps) c.offset += delta;
    for (const e of errors) {
      e.start += delta;
      e.end += delta;
    }
    for (const e of events) {
      if ("at" in e) e.at += delta;
      else {
        e.start += delta;
        e.end += delta;
      }
    }
    for (const m of modes) m.at += delta;
  }

  splitAt(state.checkpoints, cp.offset, (c) => c.offset);
  // The block before `cp` reported these at it, and recognition from `cp` won't again.
  state.errors.push(...splitAt(state.errors, cp.offset, (e) => e.start).filter((e) => reportedBefore(e, cp.offset)));
  splitAt(state.events, cp.offset, eventPos);
  splitAt(state.modes, cp.offset, (m) => m.at);
  state.checkpoints.push(...r.checkpoints, ...cps);
  state.errors.push(...r.errors, ...errors);
  state.events.push(...r.events, ...events);
  for (const m of r.modes) if (resync === null || m.at < resync) pushMode(state.modes, m);
  if (resync === null || resyncMode === null) {
    state.requirements = r.requirements;
    state.lastTokenStart = r.lastTokenStart;
    return { from: cp.offset, to: null, delta };
  }
  // The token at the resync point has the mode it had; spans after it are unchanged.
  pushMode(state.modes, { at: resync, mode: resyncMode });
  for (const m of modes) if (m.at > resync) pushMode(state.modes, m);
  // Requirements describe the end of the text, which is past the resync point.
  if (delta !== 0) {
    state.requirements = state.requirements.map((q) =>
      q.type === "close" ? { ...q, open: q.open + delta } : { ...q, at: q.at + delta },
    );
    state.lastTokenStart += delta;
  }
  return { from: cp.offset, to: resync, delta };
};

/**
 * Text before a root checkpoint is settled once the checkpoint itself is
 * permanent: its first character is followed by another one, so appending can
 * no longer turn it into trivia (a line-start `/` into `//`) and undo it. The
 * checkpoint's own token may still change kind (`https:` → a link); text before
 * it can't. This only ever moves forward as text is appended.
 */
const settledCheckpoint = (text: string, cps: readonly Checkpoint[], end = text.length): number => {
  for (let i = cps.length - 1; i >= 0; i--) {
    const at = (cps[i] as Checkpoint).offset;
    const code = text.charCodeAt(at);
    const width = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
    if (at + width < end) return at;
  }
  return 0;
};

interface TailRepair {
  /** Text in `[cut, end)` is dropped. */
  cut: number;
  /** Inserted at `cut`. */
  closers: string;
  frames: OpenFrame[];
}

const MAX_REPAIR_ROUNDS = 64;

/**
 * Closers for `text`, innermost first. A display equation keeps whitespace
 * before its `$`: `$ x + y` closed as `$ x + y$` would render inline, so a
 * streamed equation would jump between inline and display as tokens arrive.
 */
const joinClosers = (text: string, closes: readonly Extract<Requirement, { type: "close" }>[]): string => {
  let closers = "";
  for (const r of closes) {
    if (r.display && !isWhitespace((text + closers).at(-1))) closers += " ";
    closers += r.text;
  }
  return closers;
};

/**
 * Makes `text[0..end)` parse cleanly by cutting incomplete constructs and
 * appending closers. Only constructs opened at or after `regionStart` are
 * touched. Every candidate is re-recognized before it's accepted.
 */
const repairTail = (text: string, end: number, regionStart: number, state: State, opts: HealOptions): TailRepair => {
  const ropts = recognizeOpts(opts);
  const inRegion = (r: Requirement): boolean => (r.type === "cut" ? r.at >= regionStart : r.open >= regionStart);
  // Fast path: nothing at the end needs repair.
  if (end === text.length && !effectiveRequirements(state.requirements).some(inRegion)) {
    return { cut: end, closers: "", frames: [] };
  }

  let cur = text.slice(0, end);
  const recognizeCur = (s: string) => {
    const cp = checkpointBefore(state.checkpoints, s.length);
    return { cp, rec: recognize(s, cp, ropts) };
  };
  let { cp, rec } = recognizeCur(cur);
  let failures = 0;

  for (let round = 0; round < MAX_REPAIR_ROUNDS; round++) {
    const reqs = effectiveRequirements(rec.requirements).filter(inRegion);
    let cutAt = Number.POSITIVE_INFINITY;
    for (const r of reqs) if (r.type === "cut" && r.at < cur.length) cutAt = Math.min(cutAt, r.at);
    if (cutAt !== Number.POSITIVE_INFINITY) {
      cur = cur.slice(0, Math.max(cutAt, regionStart));
      ({ cp, rec } = recognizeCur(cur));
      continue;
    }

    const closes = reqs.filter((r): r is Extract<Requirement, { type: "close" }> => r.type === "close");
    if (closes.length === 0) return { cut: cur.length, closers: "", frames: [] };
    for (const sep of ["", " "]) {
      const closers = joinClosers(cur + sep, closes);
      const candidate = cur + sep + closers;
      const check = recognize(candidate, cp, ropts);
      if (!effectiveRequirements(check.requirements).some(inRegion) && check.errors.length <= rec.errors.length) {
        return {
          cut: cur.length,
          closers: sep + closers,
          frames: closes.map((r) => ({ frame: r.frame, open: r.open })),
        };
      }
    }
    // The closers merged with the last token (e.g. `\` + `*`): drop that token.
    // After a few tries, drop the whole outermost open construct instead, so
    // pathological input (thousands of nested blocks) stays linear.
    failures++;
    let at: number;
    if (failures <= 2 && rec.lastTokenStart > regionStart && rec.lastTokenStart < cur.length) {
      at = rec.lastTokenStart;
    } else {
      at = Math.min(...closes.map((r) => r.open));
      if (failures > 3 || at <= regionStart || at >= cur.length) at = Math.max(regionStart, cp?.offset ?? 0);
    }
    if (at >= cur.length) break;
    cur = cur.slice(0, at);
    ({ cp, rec } = recognizeCur(cur));
  }
  return { cut: Math.max(regionStart, cp?.offset ?? 0), closers: "", frames: [] };
};

/**
 * Streaming into the middle of a document: the healed region's last characters
 * can change how the untouched suffix lexes (`p` + `*bold*` makes `*` a
 * word-internal star). Pick the first separator that keeps the suffix parsing
 * as it did without the region.
 */
const SEPARATORS = ["", "\u200b", " ", "\n"];
const separateRegion = (
  text: string,
  regionStart: number,
  regionEnd: number,
  tail: TailRepair,
  state: State,
  opts: HealOptions,
): TailRepair => {
  const ropts = recognizeOpts(opts);
  const cp = checkpointBefore(state.checkpoints, regionStart + 1);
  const suffix = text.slice(regionEnd);
  const base = recognize(text.slice(0, regionStart) + suffix, cp, ropts);
  const hard = (r: Recognition) =>
    effectiveRequirements(r.requirements).filter((q) => !(q.type === "cut" && q.soft)).length;
  for (const sep of SEPARATORS) {
    const candidate = text.slice(0, tail.cut) + tail.closers + sep + suffix;
    const r = recognize(candidate, cp, ropts);
    if (r.errors.length <= base.errors.length && hard(r) <= hard(base)) return { ...tail, closers: tail.closers + sep };
  }
  return tail;
};

/** Applies sorted, non-overlapping changes; returns the result and its patches. */
const applyChanges = (text: string, changes: readonly TextChange[], reason: (c: TextChange) => string) => {
  const parts: string[] = [];
  const patches: Patch[] = [];
  let pos = 0;
  let outLen = 0;
  for (const c of changes) {
    parts.push(text.slice(pos, c.from));
    outLen += c.from - pos;
    patches.push({
      original: { from: c.from, to: c.to },
      result: { from: outLen, to: outLen + c.insert.length },
      reason: reason(c),
    });
    parts.push(c.insert);
    outLen += c.insert.length;
    pos = c.to;
  }
  parts.push(text.slice(pos));
  return { output: parts.join(""), patches };
};

interface Core {
  source: string;
  patches: Patch[];
  stable: number;
  /** Where the text after the streaming range starts (normalized text), or `null`. */
  suffix: number | null;
  frames: OpenFrame[];
  findings: LintFinding[];
  errors: SyntaxIssue[];
}

/** Lint findings cached for the settled prefix `[0, upTo)` of the normalized text. */
interface LintCache {
  upTo: number;
  findings: LintFinding[];
  /** The findings are a free layout's (`isFreeLayout`): without the `layout-profile` rule's. */
  free?: boolean;
  /** The text after a streaming range, and its findings at offsets from its start. */
  suffix?: { text: string; findings: LintFinding[] };
}

const shiftFinding = (f: LintFinding, by: number): LintFinding => ({
  ...f,
  start: f.start + by,
  end: f.end + by,
  changes: f.changes.map((c) => ({ ...c, from: c.from + by, to: c.to + by })),
});

/** A document with a layout of its own (`// layout: free`) keeps what the layout profile would take out of it. */
const freeOpts = (opts: HealOptions): HealOptions => ({ ...opts, lint: { ...opts.lint, "layout-profile": "off" } });

const runLint = (
  text: string,
  state: State,
  from: number,
  to: number,
  opts: HealOptions,
  final: boolean,
): LintFinding[] => {
  if (to <= from) return [];
  const findings = lint(text, state, from, to, { rules: opts.lint });
  const handlers = (opts.handlers ?? []).filter((h) => h.phase === "settled");
  for (const h of handlers.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))) {
    for (const c of h.run({ text, from, to, final, modeAt: (p) => modeAt(state.modes, p) })) {
      if (c.from >= from && c.to <= to) {
        findings.push({ rule: h.name, severity: "fix", start: c.from, end: c.to, message: h.name, changes: [c] });
      }
    }
  }
  return findings;
};

/**
 * Lint findings on the text after a streaming range, from `at` on. It is linted as a text of
 * its own: the range is block-aligned and healing closes what it opens, so the suffix starts in
 * root markup, as it does on its own. The document's recognition can't be used, because the
 * half-written range shifts how the rest lexes (an open `[` swallows it). Lint rules only read
 * what is around a finding. Cached while the suffix stays the same.
 */
const lintSuffix = (text: string, at: number, opts: HealOptions, cache: LintCache): LintFinding[] => {
  const suffix = text.slice(at);
  if (cache.suffix?.text !== suffix) {
    cache.suffix = { text: suffix, findings: runLint(suffix, fullState(suffix, opts), 0, suffix.length, opts, true) };
  }
  return cache.suffix.findings.map((f) => shiftFinding(f, at));
};

const healCore = (text: string, state: State, options: HealOptions, cache: LintCache): Core => {
  const free = isFreeLayout(text);
  const opts = free ? freeOpts(options) : options;
  // The document's first lines decide for all of it: an edit there leaves no finding standing.
  if (free !== (cache.free ?? false)) {
    cache.findings = [];
    cache.upTo = 0;
    cache.suffix = undefined;
    cache.free = free;
  }
  const final = opts.final === true;
  // A complete document has nothing being written: final mode heals it whole.
  const region = final ? null : (opts.streamingRange ?? null);
  const regionStart = region ? Math.min(region.from, text.length) : 0;
  const regionEnd = region ? Math.min(Math.max(region.to, regionStart), text.length) : text.length;

  let tail: TailRepair = { cut: regionEnd, closers: "", frames: [] };
  if (!final) tail = repairTail(text, regionEnd, regionStart, state, opts);
  if (region && regionEnd < text.length) tail = separateRegion(text, regionStart, regionEnd, tail, state, opts);

  // In a range, settled text runs to its last checkpoint that more writing can't change, as
  // at the end of a document; the text before the range is settled whatever the range holds.
  const lastCp = settledCheckpoint(text, state.checkpoints, regionEnd);
  let stable = final ? text.length : Math.min(lastCp, tail.cut);
  if (region) stable = Math.max(stable, regionStart);

  // Lint the settled prefix; findings before `cache.upTo` are reused.
  if (cache.upTo > stable) {
    cache.findings = cache.findings.filter((f) => f.end <= stable);
    cache.upTo = Math.min(cache.upTo, stable);
  }
  cache.findings.push(...runLint(text, state, cache.upTo, stable, opts, final));
  cache.upTo = stable;
  const findings = cache.findings;

  // The text after the range is settled and linted as it would be on its own.
  const suffixFindings = region && regionEnd < text.length ? lintSuffix(text, regionEnd, opts, cache) : [];
  const changes = fixChanges(findings);
  if (tail.cut < regionEnd || tail.closers !== "") {
    changes.push({ from: tail.cut, to: regionEnd, insert: tail.closers });
  }
  changes.push(...fixChanges(suffixFindings));
  const reasons = new Map<TextChange, string>();
  for (const f of [...findings, ...suffixFindings]) for (const c of f.changes) reasons.set(c, `lint:${f.rule}`);
  let { output, patches } = applyChanges(
    text,
    changes,
    (c) => reasons.get(c) ?? (c.insert ? "heal:close" : "heal:cut"),
  );

  const outputHandlers = (opts.handlers ?? []).filter((h) => h.phase === "output");
  if (outputHandlers.length > 0) {
    const map1 = new SourceMap(patches);
    const extra: TextChange[] = [];
    for (const h of outputHandlers.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))) {
      extra.push(...h.run({ text: output, from: 0, to: output.length, final, modeAt: () => "markup" }));
    }
    if (extra.length > 0) {
      const sorted = extra.sort((a, b) => a.from - b.from);
      const second = applyChanges(output, sorted, () => "handler");
      output = second.output;
      // Express the second stage in normalized-text coordinates for a single patch list.
      patches = [
        ...patches,
        ...second.patches.map((p) => ({
          original: { from: map1.toOriginal(p.original.from), to: map1.toOriginal(p.original.to) },
          result: p.result,
          reason: p.reason,
        })),
      ].sort((a, b) => a.original.from - b.original.from);
    }
  }

  const fixed = findings.filter((f) => f.severity === "fix");
  const errors = state.errors.filter(
    (e) => e.start < stable && !fixed.some((f) => e.start >= f.start && e.start <= f.end),
  );
  // A complete document is not repaired: whatever is still open at its end is an error.
  if (final) {
    for (const r of effectiveRequirements(state.requirements)) {
      if (r.type === "close") errors.push({ start: r.open, end: r.open + 1, message: "unclosed delimiter" });
      else if (!r.soft) errors.push({ start: r.at, end: text.length, message: r.reason });
    }
  }

  return {
    source: output,
    patches,
    stable,
    suffix: region ? regionEnd : null,
    frames: tail.frames,
    findings: suffixFindings.length ? [...findings, ...suffixFindings] : findings,
    errors,
  };
};

const toResult = (input: string, norm: ReturnType<typeof normalize>, core: Core): HealResult => {
  const normMap = new SourceMap(norm.patches);
  const healMap = new SourceMap(core.patches);
  const toInput = (pos: number, assoc: 1 | -1 = 1): number => normMap.toOriginal(healMap.toOriginal(pos, assoc), assoc);
  const toSource = (pos: number): number => healMap.toResult(normMap.toResult(Math.min(pos, input.length)));
  const toInputRange = <T extends { start: number; end: number }>(x: T): T => ({
    ...x,
    start: normMap.toOriginal(x.start),
    end: normMap.toOriginal(x.end),
  });
  return {
    source: core.source,
    stableOffset: healMap.toResult(core.stable),
    suffixOffset: core.suffix === null ? null : healMap.toResult(core.suffix),
    map: { toSource, toInput },
    patches: core.patches,
    openFrames: core.frames.map((f) => ({ ...f, open: normMap.toOriginal(f.open) })),
    findings: core.findings.map(toInputRange),
    errors: core.errors.map(toInputRange),
  };
};

/** `streamingRange` is given in input offsets; healing works on normalized text. */
const normalizedOpts = (opts: HealOptions, norm: ReturnType<typeof normalize>): HealOptions => {
  const range = opts.streamingRange;
  if (!range || norm.patches.length === 0) return opts;
  const map = new SourceMap(norm.patches);
  return { ...opts, streamingRange: { from: map.toResult(range.from), to: map.toResult(range.to) } };
};

/** Heals a complete or partial Typst source in one call. */
export const heal = (input: string, opts: HealOptions = {}): HealResult => {
  const norm = normalize(input, { unwrapFences: opts.unwrapFences, streaming: !opts.final });
  const state = fullState(norm.text, opts);
  return toResult(input, norm, healCore(norm.text, state, normalizedOpts(opts, norm), { upTo: 0, findings: [] }));
};

/** An incremental healer ({@link createHealer}): every change returns what {@link heal} gives for the new input. */
export interface Healer {
  /** Appends streamed text. */
  push(chunk: string): HealResult;
  /** Replaces the whole input (e.g. a `source` prop that grows); diffs it against the previous one. */
  set(input: string): HealResult;
  /** Applies an edit to the input (editors, collaboration, AI rewrites). */
  applyEdit(edit: TextEdit): HealResult;
  /**
   * Marks `[from, to)` of the input as being written by a model (an edit streaming into the
   * document, PLAN §5.2): only it is repaired, as a tail, and the text after it is settled.
   * Edits move it, and text inserted at its end extends it. On a finished healer, the document
   * is being written again: it heals in streaming mode until `finish()`. `null` heals the whole
   * tail again.
   */
  setStreamingRange(range: Range | null): HealResult;
  /** The range `setStreamingRange` marked, as edits since have moved it, or `null`. */
  readonly streamingRange: Range | null;
  /** The stream ended: heal the complete document (no tail repair). */
  finish(): HealResult;
  /** The latest result. */
  result(): HealResult;
  /** Starts over with `input` (default "") and the healer's original options (undoes `finish`, `setStreamingRange`). */
  reset(input?: string): void;
  /** The current raw input, before normalization: everything pushed, set or edited in so far. */
  readonly input: string;
}

/** Incremental healer: re-parses only from the last checkpoint before each change. */
export const createHealer = (options: HealOptions = {}): Healer => {
  let opts: HealOptions = { ...options };
  let input = "";
  let norm = normalize("", { unwrapFences: opts.unwrapFences, streaming: true });
  let text = norm.text;
  let state = fullState(text, opts);
  let cache: LintCache = { upTo: 0, findings: [] };
  let last: HealResult = toResult(input, norm, healCore(text, state, opts, cache));

  /** Moves the streaming range with an edit to the input: text typed at its end extends it. */
  const trackRange = (edit: TextEdit | null): void => {
    const range = opts.streamingRange;
    if (!range || !edit) return;
    opts = { ...opts, streamingRange: { from: mapPosition(range.from, edit, -1), to: mapPosition(range.to, edit, 1) } };
  };

  /** `inputEdit`, if known, turns the previous input into `nextInput`. */
  const update = (nextInput: string, inputEdit: TextEdit | null = null): HealResult => {
    const wasRaw = norm.patches.length === 0;
    input = nextInput;
    norm = normalize(input, { unwrapFences: opts.unwrapFences, streaming: !opts.final });
    const next = norm.text;
    if (next !== text) {
      // Without normalization patches the normalized texts are the inputs, so
      // the caller's edit applies as is and the O(n) diff is skipped.
      const edit: TextEdit | null =
        inputEdit && wasRaw && norm.patches.length === 0
          ? inputEdit
          : next.length >= text.length && next.startsWith(text)
            ? { from: text.length, to: text.length, insert: next.slice(text.length) }
            : diffEdit(text, next);
      text = next;
      if (edit) {
        const u = updateState(state, text, edit, opts);
        if (cache.upTo > u.from) {
          const kept = cache.findings.filter((f) => f.end <= u.from && f.start < u.from);
          // Lint rules only read the text, events and modes around a finding, all
          // unchanged past the resync point: reuse those findings and re-lint up to
          // it. Handlers may read anything, so their findings are recomputed.
          const settledHandlers = (opts.handlers ?? []).some((h) => h.phase === "settled");
          if (u.to !== null && cache.upTo > u.to - u.delta && !settledHandlers) {
            const oldAt = u.to - u.delta;
            const shifted = cache.findings
              .filter((f) => f.start >= oldAt)
              .map((f) => ({
                ...f,
                start: f.start + u.delta,
                end: f.end + u.delta,
                changes: f.changes.map((c) => ({ ...c, from: c.from + u.delta, to: c.to + u.delta })),
              }));
            const relintOpts = isFreeLayout(text) ? freeOpts(opts) : opts;
            const relinted = runLint(text, state, u.from, u.to, relintOpts, opts.final === true);
            cache.findings = [...kept, ...relinted, ...shifted];
            cache.upTo += u.delta;
          } else {
            cache.findings = kept;
            cache.upTo = u.from;
          }
        }
      }
    }
    last = toResult(input, norm, healCore(text, state, normalizedOpts(opts, norm), cache));
    return last;
  };

  return {
    push: (chunk) => {
      const edit = { from: input.length, to: input.length, insert: chunk };
      trackRange(edit);
      return update(input + chunk, edit);
    },
    set: (nextInput) => {
      trackRange(diffEdit(input, nextInput));
      return update(nextInput);
    },
    applyEdit: (edit) => {
      trackRange(edit);
      return update(applyEdit(input, edit), edit);
    },
    setStreamingRange: (range) => {
      opts = { ...opts, streamingRange: range, final: range ? false : opts.final };
      cache = { upTo: 0, findings: [] };
      return update(input);
    },
    finish: () => {
      opts = { ...opts, final: true, streamingRange: null };
      cache = { upTo: 0, findings: [] };
      return update(input);
    },
    result: () => last,
    reset: (nextInput = "") => {
      opts = { ...options };
      input = "";
      norm = normalize("", { unwrapFences: opts.unwrapFences, streaming: true });
      text = norm.text;
      state = fullState(text, opts);
      cache = { upTo: 0, findings: [] };
      last = update(nextInput);
    },
    get input() {
      return input;
    },
    get streamingRange() {
      return opts.streamingRange ?? null;
    },
  };
};
