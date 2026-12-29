// How a document asks for Typst's own layout. A worksheet is laid out so that Word can reproduce it (the engine's layout
// profile, #129); a designed page (a newspaper, a poster) sets its own leading, justification and hyphenation, and
// falls apart without them. The document says which it is, in a comment, because one conversation writes both kinds, and
// because everything that reads the text (heal, the engine, a server) then agrees without being told.

const FREE = /^\uFEFF?(?:[ \t]*(?:\/\/[^\r\n]*)?\r?\n)*?[ \t]*\/\/[ \t]*layout:[ \t]*free[ \t]*\r?\n/;

/**
 * Whether a document asks to be laid out as Typst does on its own: a line `// layout: free` among the comments it starts
 * with. Its leading, justification, hyphenation and rounded corners are then its own; otherwise the engine's layout
 * profile sets them, so that a DOCX export matches the pages line for line.
 */
export const isFreeLayout = (source: string): boolean => FREE.test(source);
