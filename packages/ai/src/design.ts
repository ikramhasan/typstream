// Designed pages (posters, newspapers, covers): what a system prompt says so that a model lays a page out itself,
// instead of writing a document that flows. `// layout: free` is core's `isFreeLayout`.

/**
 * The rules {@link designPrompt} is made of, one a line: free layout, and Typst's own way of placing things. They name
 * no look: the user's request decides that.
 * @beta
 */
export const designPromptRules: readonly string[] = [
  "Start the document with the line `// layout: free`. Leading, justification, hyphenation and rounded corners are then yours to set; without it they are fixed.",
  "The request decides the design. Commit to a distinct look that suits it: typefaces, colour, contrast of scale, composition. Never fall back on a generic page.",
  "Write the copy in full: real sentences, no lorem ipsum, no placeholders. Fill the page as a printed page is filled.",
  "Set the page with `#set page(width: , height: , margin: , fill: )`. Keep to the number of pages asked for: what doesn't fit makes another page, so plan the room.",
  "`#place(top + left, dx: , dy: , body)` puts things anywhere, over each other too; what is placed later is on top. Text in the flow (`#grid`, `#columns`, `#block(width: )`) can't collide; placed text can, so leave it room.",
  "A box with a fixed height doesn't grow: `clip: true` cuts off what doesn't fit, without it the text runs out of the box. Give text a width, and a height only when you know it fits.",
  '`leading` and `justify` belong to `par`, never to `text`. Pictures: `#image(path, width: , height: , fit: "cover")`, only files you were given.',
  "Running text at 7pt or more, in a colour that stands out from what is behind it.",
];

/**
 * The part of a system prompt for designed pages: posters, newspapers, magazine covers, flyers. Add it when a request
 * asks for one, or always, with a line on when it applies. Tell the model which pictures and fonts it can use yourself.
 * Then let it see its page: `fixLoop` with `review` (`@typstream/node`).
 * @beta
 */
export const designPrompt = (): string =>
  `# Designed pages\n\nFor a page whose look is the point (a poster, a newspaper, a cover, a flyer), not for worksheets and other documents that flow:\n\n${designPromptRules.map((r) => `- ${r}`).join("\n")}\n`;
