// validate() and render(): one-shot compiles of a finished document (PLAN §5.7).

import {
  type CompileTarget,
  type Diagnostic,
  type DocxFonts,
  hasErrors,
  normalizeDiagnostics,
  type TypstreamPlugin,
} from "@typstream/core";
import { type DocxModel, type DocxPictureData, writeDocx } from "@typstream/docx";
import { DOCX_MARGIN_PROBE } from "@typstream/engine/server";
import { type HealOptions, heal, type LintFinding } from "@typstream/heal";
import { compileOnce, type DocumentOptions } from "./engine";
import { pluginSetup } from "./plugins";

/** Options for {@link validate}: the document's, plus what to check it for. @public */
export interface ValidateOptions extends DocumentOptions {
  /**
   * Which output to compile for. Default `paged`, what gets printed; `html`
   * also catches problems specific to HTML export.
   */
  target?: CompileTarget;
  /**
   * Report `@typstream/heal`'s lint findings as warnings (default true). They
   * catch Markdown habits that compile but render wrongly (`**bold**`,
   * `$5 and $10`). Pass heal's `lint` settings to configure single rules.
   */
  lint?: boolean | HealOptions["lint"];
}

/** What {@link validate} found. @public */
export interface ValidateResult {
  /** No errors. Warnings (including lint findings) don't count. */
  ok: boolean;
  /** Sorted and deduplicated; positions are UTF-16 offsets into the source. */
  diagnostics: Diagnostic[];
  /** Pages of the paged document, when it compiled. */
  pageCount?: number;
  /** Wall-clock milliseconds. */
  ms: number;
}

const quote = (s: string): string => (s.includes("`") ? `\`\` ${s} \`\`` : `\`${s}\``);

/** The finding's fix as one instruction over its whole range (`**a**` → `*a*`, not two `**` → `*`). */
const suggestion = (source: string, finding: LintFinding): string[] => {
  const changes = [...finding.changes].sort((a, b) => a.from - b.from);
  const first = changes[0];
  if (!first) return [];
  const from = Math.min(finding.start, first.from);
  const to = Math.max(finding.end, ...changes.map((c) => c.to));
  let fixed = "";
  let at = from;
  for (const c of changes) {
    fixed += source.slice(at, c.from) + c.insert;
    at = c.to;
  }
  fixed += source.slice(at, to);
  const old = source.slice(from, to);
  if (old && fixed) return [`replace ${quote(old)} with ${quote(fixed)}`];
  return [old ? `remove ${quote(old)}` : `insert ${quote(fixed)}`];
};

/**
 * Heal's messages describe what it did to a stream ("…; escaped it (`\@`)").
 * Nothing was changed here, and the hint already says what to change.
 */
const reportMessage = (message: string): string => message.replace(/; escaped it.*$/, "");

/** heal's lint findings on the finished document, as diagnostics: the plugins' rules and settings, then the call's. */
export const lintDiagnostics = (
  source: string,
  lint: ValidateOptions["lint"],
  plugins?: readonly TypstreamPlugin[],
): Diagnostic[] => {
  if (lint === false) return [];
  const setup = pluginSetup(plugins, {});
  const settings = { ...setup.lint, ...(typeof lint === "object" ? lint : {}) };
  const { findings } = heal(source, {
    final: true,
    unwrapFences: "never",
    ...(Object.keys(settings).length ? { lint: settings } : {}),
    ...(setup.handlers.length ? { handlers: setup.handlers } : {}),
  });
  return findings.map((f) => ({
    severity: "warning",
    span: { from: f.start, to: f.end },
    message: reportMessage(f.message),
    hints: suggestion(source, f),
    trace: [],
    source: "heal",
    code: f.rule,
  }));
};

/**
 * Checks a finished document before it is saved: compiles it (without
 * exporting) and adds lint findings. Never throws for a broken document; a
 * compile that exceeds the watchdog budget or crashes the engine is reported
 * as an error diagnostic (`code: "timeout"` / `"engine-crashed"`).
 *
 * @example
 * ```ts
 * const { ok, diagnostics } = await validate(source);
 * if (!ok) prompt = formatDiagnosticsForLLM(source, diagnostics);
 * ```
 * @public
 */
export const validate = async (source: string, options: ValidateOptions = {}): Promise<ValidateResult> => {
  const t0 = performance.now();
  const compiled = await compileOnce(source, options.target === "html" ? "html" : "check", options);
  const diagnostics = normalizeDiagnostics([
    ...compiled.diagnostics,
    ...lintDiagnostics(source, options.lint, options.plugins),
  ]);
  return {
    ok: !hasErrors(diagnostics),
    diagnostics,
    ...(compiled.result?.pageCount !== undefined ? { pageCount: compiled.result.pageCount } : {}),
    ms: performance.now() - t0,
  };
};

/** Options for {@link render}: the document's, plus how a DOCX embeds its fonts. @public */
export interface RenderOptions extends DocumentOptions {
  /**
   * DOCX only: embed each font whole (`"full"`, the default), so text typed into the file later keeps its font, or
   * as a subset of the glyphs the document uses (`"subset"`: a few kilobytes a face instead of hundreds). A character
   * typed later that a subset lacks shows in a fallback font; Basic Latin and Latin-1 are always kept.
   */
  fonts?: DocxFonts;
}

/** What {@link render} exports: a PDF, an HTML document, SVG pages, or a DOCX file (`docx` is in beta). @public */
export type RenderFormat = "pdf" | "html" | "svg" | "docx";

/** What {@link render} produces per format: PDF bytes, an HTML document, one SVG per page, DOCX bytes. @public */
export interface RenderData {
  /** The PDF file's bytes. */
  pdf: Uint8Array;
  /** The HTML document Typst's HTML export writes. */
  html: string;
  /** One SVG string per page, in page order. */
  svg: string[];
  /** The DOCX file's bytes: an editable Word document, laid out as the PDF is. @beta */
  docx: Uint8Array;
}

/**
 * What {@link render} returns: with `ok`, the exported `data`, its warnings
 * and, except for HTML, the page count; otherwise the errors that stopped the
 * compile. `ms` is wall-clock milliseconds either way.
 * @public
 */
export type RenderResult<F extends RenderFormat = RenderFormat> =
  | { ok: true; diagnostics: Diagnostic[]; data: RenderData[F]; pageCount?: number; ms: number }
  | { ok: false; diagnostics: Diagnostic[]; ms: number };

/**
 * Compiles and exports a document. Diagnostics are Typst's only (no lint);
 * `ok: false` means it didn't compile and there's no data.
 * @public
 */
export const render = async <F extends RenderFormat>(
  source: string,
  format: F,
  options: RenderOptions = {},
): Promise<RenderResult<F>> => {
  const t0 = performance.now();
  // A DOCX export's compile records the page margins, which laid-out pages don't keep.
  const text = format === "docx" ? source + DOCX_MARGIN_PROBE : source;
  const compiled = await compileOnce(text, format, options, {
    subsetFonts: format === "docx" && options.fonts === "subset",
  });
  const diagnostics = normalizeDiagnostics(compiled.diagnostics);
  const r = compiled.result;
  const ms = performance.now() - t0;
  if (!compiled.ok || !r) return { ok: false, diagnostics, ms };
  const data = (
    format === "pdf"
      ? r.pdf
      : format === "html"
        ? r.html
        : format === "docx"
          ? writeDocx(JSON.parse(r.model ?? "{}"), r.fonts ?? [], r.pictures ?? [])
          : (r.pages ?? []).map((p) => p.svg)
  ) as RenderData[F];
  return { ok: true, diagnostics, data, ...(r.pageCount !== undefined ? { pageCount: r.pageCount } : {}), ms };
};

/**
 * What {@link render} writes a DOCX from: the document model and the data it names, for tools that check exports
 * against Typst's own layout (tools/docx-check reads where pictures are).
 * @internal
 */
export const renderDocxModel = async (
  source: string,
  options: RenderOptions = {},
  /** A picture of every equation too, as `export/clipboard` asks. */
  equationPictures = false,
): Promise<
  | {
      ok: true;
      diagnostics: Diagnostic[];
      model: DocxModel;
      fonts: Uint8Array[];
      pictures: DocxPictureData[];
    }
  | { ok: false; diagnostics: Diagnostic[] }
> => {
  const compiled = await compileOnce(source + DOCX_MARGIN_PROBE, "docx", options, {
    subsetFonts: options.fonts === "subset",
    equationPictures,
  });
  const diagnostics = normalizeDiagnostics(compiled.diagnostics);
  const r = compiled.result;
  if (!compiled.ok || !r?.model) return { ok: false, diagnostics };
  return { ok: true, diagnostics, model: JSON.parse(r.model), fonts: r.fonts ?? [], pictures: r.pictures ?? [] };
};
