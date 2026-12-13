// <Typstream> rendered on the server (Next.js's App Router, renderToString): an empty element, or the document's
// static HTML (`staticHtml`, from @typstream/node's renderStaticHtml) inside it, marked for mountTypstream to replace.
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Typstream } from "../src/index";

describe("<Typstream> on the server", () => {
  it("renders an empty element without static HTML", () => {
    expect(renderToString(createElement(Typstream, { source: "= Hi" }))).toBe('<div class="typstream-host"></div>');
  });

  it("renders the static HTML inside the element, marked as the server's", () => {
    const html = renderToString(
      createElement(Typstream, { source: "= Hi", staticHtml: "<h1>Hi</h1><p>Text &amp; more</p>", id: "doc" }),
    );
    expect(html).toBe(
      '<div class="typstream-host" id="doc"><div data-typstream-static=""><h1>Hi</h1><p>Text &amp; more</p></div></div>',
    );
  });
});
