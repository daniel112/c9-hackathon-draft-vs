import { describe, expect, it } from "vitest";
import { helpLevelLabel } from "./leaderboard";

describe("helpLevelLabel", () => {
  it("shows the help level the player chose on Start", () => {
    expect(helpLevelLabel("easy")).toBe("Easy");
    expect(helpLevelLabel("normal")).toBe("Normal");
    expect(helpLevelLabel("hard")).toBe("Hard");
  });

  it("shows Friend for two-player rows, which are stored as local", () => {
    expect(helpLevelLabel("local")).toBe("Friend");
  });
});
