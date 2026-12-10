import { packageConfig } from "../../tools/repo/tsup";

// index: the DOCX writer. clipboard: the clipboard's HTML and text (`@typstream/docx/clipboard`), a chunk of its own
// for the engine's worker to load on the first copy.
export default packageConfig({ entry: ["src/index.ts", "src/clipboard.ts"] });
