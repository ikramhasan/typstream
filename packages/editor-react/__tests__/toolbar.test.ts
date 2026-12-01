// The fixed toolbar's layout without a browser: which groups go into the ⋮ menu when the row has
// no room, least used first, and the font size's steps.
import { describe, expect, it } from "vitest";
import { groupsToHide } from "../src/toolbar";
import { stepSize } from "../src/tools";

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

  it("ranks a group an app's layout made by the group its first control is from", () => {
    // `marks+5`: bold, italic and underline in a group of their own, as the app laid them out.
    const keys = ["marks+0", "add", "tools", "script", "clear"];
    const sized = new Map(keys.map((k) => [k, 100]));
    expect(groupsToHide(keys, sized, 300)).toEqual(["script", "clear", "tools"]);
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
