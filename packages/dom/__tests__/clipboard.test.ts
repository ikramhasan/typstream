// copyDocument against a stand-in for the async clipboard: what it writes, and that the write starts before the
// export finishes (Safari writes only within the user's action).

import { afterEach, describe, expect, it, vi } from "vitest";
import { copyDocument } from "../src/export/clipboard";

class Item {
  constructor(readonly items: Record<string, Promise<Blob>>) {}
}

const stub = (
  write = vi.fn(async (items: Item[]) => void (await Promise.all(Object.values(items[0]?.items ?? {})))),
) => {
  const writeText = vi.fn(async (_: string) => {});
  vi.stubGlobal("navigator", { clipboard: { write, writeText } });
  vi.stubGlobal("ClipboardItem", Item);
  return { write, writeText };
};

afterEach(() => vi.unstubAllGlobals());

describe("copyDocument", () => {
  it("writes the HTML and the text, starting before the export finishes", async () => {
    const { write } = stub();
    let finish = (_: { html: string; text: string }) => {};
    const exported = new Promise<{ html: string; text: string }>((resolve) => {
      finish = resolve;
    });
    const copied = copyDocument(exported);
    // Inside the click: the write has started, with promises of the blobs.
    expect(write).toHaveBeenCalledTimes(1);
    finish({ html: "<p>Hi</p>", text: "Hi" });
    await copied;
    const item = (write.mock.calls[0]?.[0] as Item[])[0] as Item;
    expect(Object.keys(item.items)).toEqual(["text/html", "text/plain"]);
    const html = (await item.items["text/html"]) as Blob;
    expect(html.type).toBe("text/html");
    expect(await html.text()).toBe("<p>Hi</p>");
    expect(await ((await item.items["text/plain"]) as Blob).text()).toBe("Hi");
  });

  it("rejects with the export's error when the export fails", async () => {
    stub(
      vi.fn(async (items: Item[]) => {
        await Promise.all(Object.values(items[0]?.items ?? {}));
      }),
    );
    await expect(copyDocument(Promise.reject(new Error("does not compile")))).rejects.toThrow("does not compile");
  });

  it("writes the text alone where there is no ClipboardItem", async () => {
    const { writeText } = stub();
    vi.stubGlobal("ClipboardItem", undefined);
    await copyDocument({ html: "<p>Hi</p>", text: "Hi" });
    expect(writeText).toHaveBeenCalledWith("Hi");
  });
});
