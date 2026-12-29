// A free layout's DOCX rewrites its fonts (src/statics.rs): what their makers allow stays with them.
import { expect, it } from "vitest";
import { Engine } from "./support/engine.js";
import { fonts } from "./support/fonts.js";

/** Where a table is in a font file. */
const table = (data: Uint8Array, tag: string): number => {
  const view = new DataView(data.buffer, data.byteOffset);
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + 16 * i;
    if (String.fromCharCode(...data.subarray(at, at + 4)) === tag) return view.getUint32(at + 8);
  }
  throw new Error(`no ${tag}`);
};
const fsType = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset).getUint16(table(data, "OS/2") + 8);

it("keeps a font's embedding bits, and embeds one that forbids subsetting whole", () => {
  // Libertinus Serif, licensed for preview and print, without subsetting. (A copy: the files are shared.)
  const font = Uint8Array.from(fonts().find((f) => /LibertinusSerif-Regular/.test(f.name))?.bytes ?? []);
  new DataView(font.buffer).setUint16(table(font, "OS/2") + 8, 0x0104);
  Engine.add_font(font);
  const engine = new Engine();
  engine.set_source("/main.typ", "#set page(width: 200pt, height: 100pt)\nLicensed");
  const r = engine.compile_docx_model(false, false, true);
  const model = JSON.parse(r.model ?? "{}");
  expect(model.fonts.map((f: { subset: boolean }) => f.subset)).toEqual([false]);
  expect(r.fonts?.map(fsType)).toEqual([0x0104]);
});
