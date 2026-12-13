import { packageConfig } from "../../tools/repo/tsup";

// index: the DOCX writer. clipboard: the clipboard's HTML and text (`@typstream/docx/clipboard`), a chunk of its own
// for the engine's worker to load on the first copy. static: a document as static HTML for web pages
// (`@typstream/docx/static`), which `@typstream/node`'s `renderStaticHtml` writes.
export default packageConfig({ entry: ["src/index.ts", "src/clipboard.ts", "src/static.ts"] });
