import { describe, expect, it } from "vitest";
import { filePage, fileTabLabel, foldersAbove, lookOfPage, uriOfPage } from "./filePage";
import { parseRoute } from "./route";

describe("filePage", () => {
  it("comes back to the same file, whatever its key holds", () => {
    for (const uri of ["s3://b/a.csv", "s3://b/x/y z/50% off?#1.csv", "s3://b/x//é+&=.csv"]) {
      const route = parseRoute(filePage(uri));
      expect(route.command).toBe("@file");
      expect(uriOfPage(route.name)).toBe(uri);
    }
  });

  it("keeps the look in the address, leaving the preview out", () => {
    expect(parseRoute(filePage("s3://b/a.csv")).args).toEqual({});
    expect(lookOfPage(parseRoute(filePage("s3://b/a.csv", "head")).args)).toBe("head");
    expect(lookOfPage({ tab: "nonsense" })).toBe("page");
  });
});

describe("fileTabLabel", () => {
  it("is the file's name, with its look when that isn't the preview", () => {
    expect(fileTabLabel("b/raw/a.csv", {})).toBe("a.csv");
    expect(fileTabLabel("b/raw/a.csv", { tab: "history" })).toBe("a.csv · versions");
  });
});

describe("foldersAbove", () => {
  it("goes from the bucket down to the file's folder", () => {
    expect(foldersAbove("s3://b/x/y/a.csv")).toEqual([
      { label: "b", uri: "s3://b/" },
      { label: "x", uri: "s3://b/x/" },
      { label: "y", uri: "s3://b/x/y/" },
    ]);
    expect(foldersAbove("s3://b/a.csv")).toEqual([{ label: "b", uri: "s3://b/" }]);
  });
});
