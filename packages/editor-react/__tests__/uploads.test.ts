// What an upload does to the source, without a browser: the URL in place of the temporary path, the
// image taken out when it fails, and the key the document has the URL's file by.
import { describe, expect, it } from "vitest";
import { fileKeyOf, withoutImage, withUrl } from "../src/uploads";

describe("an upload's source", () => {
  it("names the URL wherever the temporary path was", () => {
    const text = 'A #image("images/a.png") and\n\n#image("images/a.png")\n\n#image("images/b.png")';
    expect(withUrl(text, "images/a.png", 'https://x.org/a "1".png')).toBe(
      'A #image("https://x.org/a \\"1\\".png") and\n\n#image("https://x.org/a \\"1\\".png")\n\n#image("images/b.png")',
    );
  });

  it("takes a failed image out, with the line it had to itself", () => {
    const call = '#image("images/a.png")';
    expect(withoutImage(`Intro.\n\n${call}\n\nNext.`, "images/a.png")).toBe("Intro.\n\nNext.");
    expect(withoutImage(`Intro.\n\n${call}`, "images/a.png")).toBe("Intro.\n");
    expect(withoutImage(`${call}\n\nNext.`, "images/a.png")).toBe("Next.");
    expect(withoutImage(`Before,${call} after.`, "images/a.png")).toBe("Before, after.");
    expect(withoutImage(`A${call}B${call}C`, "images/a.png")).toBe("ABC");
    expect(withoutImage('#image("images/b.png")', "images/a.png")).toBe('#image("images/b.png")');
  });

  it("has the URL's file where Typst reads it", () => {
    expect(fileKeyOf("https://cdn.example.org/a/b.png")).toBe("/https:/cdn.example.org/a/b.png");
  });
});
