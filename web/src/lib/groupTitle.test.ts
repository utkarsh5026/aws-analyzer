import { describe, expect, it } from "vitest";
import { groupTitle } from "./groupTitle";

describe("groupTitle", () => {
  it("splits the emoji from the words", () => {
    expect(groupTitle("🩺 When something goes wrong")).toEqual({ mark: "🩺", words: "When something goes wrong" });
  });

  it("drops the variation selector an emoji may carry", () => {
    expect(groupTitle("🗂️ Tables")).toEqual({ mark: "🗂", words: "Tables" });
    expect(groupTitle("▶️ Run a query yourself")).toEqual({ mark: "▶", words: "Run a query yourself" });
  });

  it("reads Lambda's λ and the arrows as marks", () => {
    expect(groupTitle("λ Functions")).toEqual({ mark: "λ", words: "Functions" });
    expect(groupTitle("⬇ Download")).toEqual({ mark: "⬇", words: "Download" });
  });

  it("leaves a title with no mark as it is", () => {
    expect(groupTitle("Other")).toEqual({ mark: "", words: "Other" });
  });
});
