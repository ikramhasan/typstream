// @typstream/dom: framework-free renderers for typstream's output (PLAN §4.1,
// §6.5). Each target lives in its own module: html/ (Typst's HTML export) and
// paged/ (SVG pages); export/ makes downloadable files from the engine's exports.
// mount.ts puts either on an engine document: what the framework bindings wrap.

export * from "./export";
export { type StandalonePagesOptions, standalonePages } from "./export/pages";
export * from "./html";
export type { IslandInstance, IslandRenderer, IslandRenderers } from "./islands";
export {
  type MountedTypstream,
  mountTypstream,
  STATIC_HTML_ATTRIBUTE,
  type TypstreamDocxExportOptions,
  type TypstreamExportOptions,
  type TypstreamHtmlExportOptions,
  type TypstreamOptions,
} from "./mount";
export * from "./paged";
