// The plugins a worksheet renders with. The server's static HTML must be the document the page draws, so the server
// compiles with the page's plugins and what `typstream`'s <Typstream> adds before them (html-compat and universe),
// imported from their own packages: `typstream` is a client module, whose exports aren't values on the server.
import { edu } from "@typstream/edu";
import { googleFonts } from "@typstream/google-fonts";
import { htmlCompat } from "@typstream/html-compat";
import { mermaid } from "@typstream/mermaid";
import { mindmap } from "@typstream/mindmap";

/** What the page's <Typstream> gets as `plugins`. */
export const PAGE_PLUGINS = [edu, googleFonts, mindmap, mermaid];

/**
 * What the server compiles with. universe and mermaid read their own files (package tarballs, the diagram
 * generator): bundled into the server, those would be the page's asset URLs, so they are imported from disk as
 * @typstream/node is (page.tsx). An app lists all three in next.config's `serverExternalPackages` instead.
 */
export const serverPlugins = async () => {
  const [{ universe }, server] = await Promise.all([
    import(/* turbopackIgnore: true */ "@typstream/universe"),
    import(/* turbopackIgnore: true */ "@typstream/mermaid"),
  ]);
  return [htmlCompat, universe, edu, googleFonts, mindmap, server.mermaid];
};
