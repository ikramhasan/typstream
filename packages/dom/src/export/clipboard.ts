// Copying a document: the engine's clipboard export (`exportClipboard()`, HTML Google Docs, Word and LibreOffice keep
// the formatting of, and plain text) written to the system clipboard.

import type { ClipboardContent } from "@typstream/core";

/**
 * Writes a document to the clipboard as `text/html` and `text/plain`, so a paste into Google Docs, Word or LibreOffice
 * keeps its formatting and a paste anywhere else its text. Call it from the click (or key) that asks for the copy,
 * with the export's promise rather than its result: browsers let a page write to the clipboard only during a user's
 * action, and Safari only if the write starts before anything is awaited. The export finishes after it.
 *
 * ```ts
 * button.onclick = () => copyDocument(doc.exportClipboard());
 * ```
 *
 * Where `ClipboardItem` is missing (Firefox before 127), it writes the text only. Rejects when the export does, or
 * when the browser refuses the write (no user action, the page not focused).
 * @beta
 */
export const copyDocument = async (content: ClipboardContent | Promise<ClipboardContent>): Promise<void> => {
  const clipboard = globalThis.navigator?.clipboard;
  if (!clipboard) throw new Error("copyDocument: the clipboard isn't available (it needs a secure context).");
  if (typeof ClipboardItem === "undefined") {
    await clipboard.writeText((await content).text);
    return;
  }
  const exported = Promise.resolve(content);
  // Promises of the blobs, not the blobs: the write starts now, inside the user's action.
  const blob = (type: "html" | "text") =>
    exported.then((c) => new Blob([c[type]], { type: type === "html" ? "text/html" : "text/plain" }));
  try {
    await clipboard.write([new ClipboardItem({ "text/html": blob("html"), "text/plain": blob("text") })]);
  } catch (error) {
    // A failed export fails the write too: its error says why.
    await exported;
    throw error;
  }
};
