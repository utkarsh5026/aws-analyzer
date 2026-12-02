import { describe, expect, it } from "vitest";
import { classes } from "./classes";

describe("classes", () => {
  it("joins the parts that are set", () => {
    expect(classes("tw:flex", false, "aa-open", null, undefined, "")).toBe("tw:flex aa-open");
  });
});
