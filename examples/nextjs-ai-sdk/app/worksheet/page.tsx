// A worksheet as a page search engines can read (#seo): rendered on the server as static HTML by @typstream/node's
// renderStaticHtml, its title and description in the page's <head>, its text and formatting in the server's HTML, and
// the live document drawn over it once the engine is ready. An app renders a document once, when it is saved, and
// stores the result; this one renders the example's offline worksheet when the page is built.
import type { Metadata } from "next";
import { WORKSHEET } from "../api/chat/worksheet";
import { serverPlugins } from "./plugins";
import { WorksheetView } from "./view";

// @typstream/node runs worker threads that load engine-wasm from its own files, so it must stay out of the server
// bundle. An app lists it in next.config's `serverExternalPackages`; in this workspace it is a symlink to the
// repository's package, which Turbopack bundles whatever that list says, so it is imported where Turbopack doesn't
// look, and Node finds it in node_modules.
const rendered = Promise.all([import(/* turbopackIgnore: true */ "@typstream/node"), serverPlugins()]).then(
  ([{ renderStaticHtml }, plugins]) => renderStaticHtml(WORKSHEET, { plugins }),
);

export async function generateMetadata(): Promise<Metadata> {
  const page = await rendered;
  return page.ok ? { title: page.title ?? "Worksheet", description: page.description } : { title: "Worksheet" };
}

export default async function WorksheetPage() {
  const page = await rendered;
  // A document that doesn't compile on the server still renders on the page, without static HTML.
  if (!page.ok) console.error("worksheet: no static HTML", page.diagnostics);
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: 16 }}>
      <WorksheetView source={WORKSHEET} staticHtml={page.ok ? page.html : undefined} />
    </main>
  );
}
