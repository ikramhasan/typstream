// The fixed toolbar's layout without a browser: which groups go into the ⋮ menu when the row has
// no room, least used first, and the font size's steps.
import { describe, expect, it } from "vitest";
import { stepSize } from "../src/size";
import { groupsToHide } from "../src/toolbar";

const KEYS = [
  "add",
  "tools",
  "zoom",
  "styles",
  "font",
  "size",
  "marks",
  "color",
  "insert",
  "align",
  "list",
  "indent",
  "clear",
  "script",
];
const widths = new Map(KEYS.map((k) => [k, 100]));

describe("the fixed toolbar's ⋮ menu", () => {
  it("keeps every group where they all fit", () => {
    expect(groupsToHide(KEYS, widths, 1400)).toEqual([]);
  });

  it("moves the least used groups into it first, leaving room for its button", () => {
    // 14 groups of 100 in 1000: ten fit beside the ⋮ button's 44, so five go.
    expect(groupsToHide(KEYS, widths, 1000)).toEqual(["script", "clear", "indent", "list", "align"]);
    // Narrower still, bold, italic and underline and the insert menu are the last to go.
    expect(groupsToHide(KEYS, widths, 300)).not.toContain("marks");
    expect(groupsToHide(KEYS, widths, 300)).not.toContain("add");
  });

  it("brings narrower groups back where a wider one left room", () => {
    const sized = new Map(widths).set("zoom", 300);
    // In 1000: script, clear, indent, list, align and insert go, then zoom (300), which leaves 256 free:
    // insert and align come back.
    expect(groupsToHide(KEYS, sized, 1000)).toEqual(["script", "clear", "indent", "list", "zoom"]);
  });

  it("keeps a group with a higher priority longer, as an app's <ToolbarGroup priority> says", () => {
    const keys = ["acme", "add", "tools", "script", "clear"];
    const sized = new Map(keys.map((k) => [k, 100]));
    // Without one, an app's group goes first.
    expect(groupsToHide(keys, sized, 300)[0]).toBe("acme");
    const ranked = (name: string) => (name === "acme" ? 20 : ["script", "clear", "tools", "add"].indexOf(name));
    expect(groupsToHide(keys, sized, 300, ranked)).toEqual(["script", "clear", "tools"]);
  });

  it("moves a plugin's own group before the editor's", () => {
    const keys = [...KEYS, "answers"];
    const all = new Map([...widths, ["answers", 100]]);
    expect(groupsToHide(keys, all, 1400)[0]).toBe("answers");
  });
});

describe("the font size's − and +", () => {
  it("steps a point at a time, to whole points", () => {
    expect(stepSize(11, 1)).toBe(12);
    expect(stepSize(11, -1)).toBe(10);
    expect(stepSize(15.4, 1)).toBe(16);
    expect(stepSize(15.4, -1)).toBe(15);
    expect(stepSize(1, -1)).toBe(1);
    expect(stepSize(400, 1)).toBe(400);
  });
});
