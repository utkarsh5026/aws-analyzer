import { describe, expect, it } from "vitest";
import type { DescribedSearch } from "../api/s3describe";
import { orderFor, rankingRoute, scopeFor } from "./describe";
import { scopeChoices } from "./folder";

const LARGEST: DescribedSearch = {
  search: "",
  where: "here",
  sort: "largest",
  readings: [],
  left_out: "",
  ranking: "largest",
};

describe("a described search", () => {
  it("looks where the words say, as far as the folder offers it", () => {
    const top = scopeChoices("s3://lake/", false);
    const inside = scopeChoices("s3://lake/raw/", false);
    expect(scopeFor("here", inside, false)).toBe("here");
    expect(scopeFor("below", inside, false)).toBe("below");
    expect(scopeFor("below", top, false)).toBe("bucket");
    expect(scopeFor("below", scopeChoices("s3://lake/raw/", true), true)).toBe("here");
    expect(scopeFor("bucket", scopeChoices("s3://lake/", true), true)).toBe("here");
  });

  it("orders the list only when an order was asked for", () => {
    expect(orderFor("")).toBeNull();
    expect(orderFor("smallest")).toEqual({ column: "size", descending: false });
    expect(orderFor("newest")).toEqual({ column: "modified", descending: true });
  });

  it("opens the ranking of the folder, or of the bucket", () => {
    expect(decodeURIComponent(rankingRoute(LARGEST, "s3://lake/raw/"))).toBe("#/s3/largest?uri=s3://lake/raw/&run=1");
    const everywhere = rankingRoute({ ...LARGEST, where: "bucket" }, "s3://lake/raw/");
    expect(decodeURIComponent(everywhere)).toBe("#/s3/largest?uri=s3://lake/&run=1");
  });
});
