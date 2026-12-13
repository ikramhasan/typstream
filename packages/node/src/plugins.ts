// Plugins on the server (PLAN §8.0): the facets a one-shot compile needs, applied as the browser's engine applies them,
// so a document validated or rendered here compiles as it does in the preview. Plugins come first, in
// `resolvePlugins` order, and the call's own options after them: their preambles run before its preamble, its files
// replace theirs. Packages load through `@typstream/engine`'s own allowlist (the plugins' `engine.packages`: fetched
// once per engine, integrity checked, mounted when a document imports them, another version substituted with a
// warning). File generators (`engine.generatorModules`, mermaid's diagrams) run here, on the main thread, before each
// compile. Plugins are the server's own code, so their modules are trusted, as a page's are in its worker.
//
// Not applied: `engine.fixerModules` (a finished document compiles as written, as the browser's exports do) and
// `engine.fontCatalogues` (the workers' fonts are fixed when they start; add a family's files with `createEngine`'s
// `fontPaths`). A family a document names that the engine lacks comes back as Typst's warning, with a hint saying so.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  type Diagnostic,
  type FileContent,
  type FileGenerator,
  type HealHandler,
  type LintSetting,
  type PackageSpec,
  resolvePlugins,
  type TypstreamPlugin,
} from "@typstream/core";
import { DocumentPackages, PackageStore } from "@typstream/engine/server";

/** What a call's plugins add to it. */
export interface PluginSetup {
  /** The plugins' preambles, then the call's. */
  preamble: string | undefined;
  /** The plugins' files. */
  files: Record<string, FileContent>;
  /** The packages documents may import. */
  packages: PackageSpec[];
  /** The file generator modules to run before each compile. */
  generatorModules: string[];
  /** heal's handlers and lint settings: the plugins', then the call's. */
  handlers: HealHandler[];
  lint: Record<string, LintSetting | boolean>;
  /** Whether a plugin names font catalogues, which the server doesn't load. */
  fontCatalogues: boolean;
}

/** The facets of `plugins`, with the call's own `preamble` after theirs. */
export const pluginSetup = (
  plugins: readonly TypstreamPlugin[] | undefined,
  own: { preamble?: string },
): PluginSetup => {
  const resolved = resolvePlugins(plugins ?? []);
  const engines = resolved.flatMap((p) => (p.engine ? [p.engine] : []));
  const preamble = [...engines.map((e) => e.preamble), own.preamble].filter((p) => p).join("\n");
  return {
    preamble: preamble || undefined,
    files: Object.assign({}, ...engines.map((e) => e.files)),
    packages: engines.flatMap((e) => e.packages ?? []),
    generatorModules: [...new Set(engines.flatMap((e) => e.generatorModules ?? []))],
    handlers: resolved.flatMap((p) => p.heal?.handlers ?? []),
    lint: Object.assign({}, ...resolved.map((p) => p.heal?.lint)),
    fontCatalogues: engines.some((e) => (e.fontCatalogues ?? []).length > 0),
  };
};

/**
 * Fetches a package's tarball: `file:` URLs from disk (what `@typstream/universe`'s vendored tarballs are in Node,
 * `new URL(…, import.meta.url)`), anything else with `fetch`.
 */
const fetchTarball = async (url: string): Promise<Response> => {
  if (!url.startsWith("file:")) return fetch(url);
  try {
    return new Response(new Uint8Array(await readFile(fileURLToPath(url))));
  } catch {
    return new Response(null, { status: 404 });
  }
};

/** Package stores by allowlist, so each tarball is fetched and unpacked once per process. */
const stores = new Map<string, PackageStore>();

const storeFor = (packages: readonly PackageSpec[]): PackageStore => {
  const key = JSON.stringify(packages.map((p) => [p.namespace, p.name, p.version, p.url, p.integrity]));
  let store = stores.get(key);
  if (!store) {
    store = new PackageStore({ allowlist: packages, trustClient: false, cache: false, fetch: fetchTarball });
    stores.set(key, store);
  }
  return store;
};

/** The packages a document imports, mounted for one compile, and what to say about those that weren't. */
export interface PreparedPackages {
  /** The imported packages' files, by their spec-prefixed paths. */
  files: Record<string, FileContent>;
  /** Typst's "package not found" said better: not allowed, or why it failed to load. */
  describe(d: Diagnostic): Diagnostic;
  /** Warnings for imports of another version than the one mounted. */
  substitutions(text: string): Diagnostic[];
}

/**
 * Loads what `source` (preamble and text) imports from `packages`, waiting until `deadline` (`performance.now()`): a
 * document importing a package nothing allows, or one that failed, gets Typst's error, described.
 */
export const preparePackages = async (
  packages: readonly PackageSpec[],
  source: string,
  deadline: number,
): Promise<PreparedPackages> => {
  const files: Record<string, FileContent> = {};
  const document = new DocumentPackages(storeFor(packages), undefined, (mounted) => Object.assign(files, mounted));
  await document.prepare(source, deadline);
  return { files, describe: (d) => document.describe(d), substitutions: (text) => document.substitutions(text) };
};

/** Generator modules by URL, imported once. */
const modules = new Map<string, Promise<FileGenerator[]>>();

const loadGenerators = (url: string): Promise<FileGenerator[]> => {
  let load = modules.get(url);
  if (!load) {
    load = import(/* @vite-ignore */ url).then((m: { default?: FileGenerator | FileGenerator[] }) => {
      const list = Array.isArray(m.default) ? m.default : m.default ? [m.default] : [];
      if (!list.every((g) => typeof g?.name === "string" && typeof g.open === "function"))
        throw new Error(`${url} doesn't default-export a file generator or an array of them`);
      return list;
    });
    // A module that failed to load is tried again on the next compile.
    load.catch(() => modules.delete(url));
    modules.set(url, load);
  }
  return load;
};

/**
 * The files the plugins' generators make from `source` (the preamble and the text), for one final compile. A
 * generator that fails is a warning, and the document compiles without its files (the browser's worker logs it).
 */
export const generateFiles = async (
  urls: readonly string[],
  source: string,
): Promise<{ files: Record<string, FileContent>; diagnostics: Diagnostic[] }> => {
  const files: Record<string, FileContent> = {};
  const diagnostics: Diagnostic[] = [];
  for (const url of urls) {
    let generators: FileGenerator[];
    try {
      generators = await loadGenerators(url);
    } catch (e) {
      diagnostics.push(generatorError(`couldn't load the file generator module ${url}`, e));
      continue;
    }
    for (const generator of generators) {
      const session = generator.open();
      try {
        Object.assign(files, await session.files(source, { mode: "final" }));
      } catch (e) {
        diagnostics.push(generatorError(`the file generator "${generator.name}" failed`, e));
      } finally {
        session.close?.();
      }
    }
  }
  return { files, diagnostics };
};

const generatorError = (message: string, e: unknown): Diagnostic => ({
  severity: "warning",
  span: null,
  message: `${message}: ${e instanceof Error ? e.message : String(e)}`,
  hints: [],
  trace: [],
  source: "typstream",
  code: "generator-failed",
});

/** Typst's warning for a family no loaded font has, with what to do on the server. */
export const describeFont = (d: Diagnostic, fontCatalogues: boolean): Diagnostic =>
  fontCatalogues && /^unknown font family: /.test(d.message)
    ? {
        ...d,
        hints: [
          ...d.hints,
          "@typstream/node doesn't load font catalogues: add the family's font files with createEngine({ fontPaths })",
        ],
      }
    : d;
