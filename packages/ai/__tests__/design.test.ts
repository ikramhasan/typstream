import { isFreeLayout } from "@typstream/core";
import { describe, expect, it } from "vitest";
import { designPrompt, designPromptRules } from "../src";

describe("designPrompt", () => {
  it("asks for the line that isFreeLayout reads", () => {
    const line = /`(\/\/ [^`]+)`/.exec(designPrompt())?.[1];
    expect(isFreeLayout(`${line}\n#set page()`)).toBe(true);
  });

  it("holds every rule", () => {
    for (const rule of designPromptRules) expect(designPrompt()).toContain(`- ${rule}\n`);
  });
});
