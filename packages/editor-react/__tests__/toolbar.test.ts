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
