import { describe, expect, it } from "vitest";
import {
  closeRegions,
  EVERY_REGION,
  isRegionCode,
  lineValue,
  pickerLines,
  REGIONS,
  type RegionLine,
  rankRegions,
  regionIn,
  regionOf,
  regionsFor,
  regionWords,
  withRecent,
} from "./regions";

const codes = (lines: RegionLine[]) => lines.map(lineValue);
const NOTHING = { query: "", yours: "us-east-1", recent: [], allowAll: false };

describe("the regions table", () => {
  it("names each region once, with a flag and an area", () => {
    expect(new Set(REGIONS.map((region) => region.code)).size).toBe(REGIONS.length);
    for (const region of REGIONS) {
      expect(region.flag).toMatch(/^[A-Z]{2}$/);
      expect(region.area).not.toBe("Other");
      expect(isRegionCode(region.code)).toBe(true);
    }
  });

  it("shows a code it doesn't know as itself, in its area", () => {
    const unknown = regionOf("eu-east-9");
    expect(unknown.place).toBe("eu-east-9");
    expect(unknown.flag).toBe("");
    expect(unknown.area).toBe("Europe");
    expect(regionOf("xx-moon-1").area).toBe("Other");
    expect(regionWords("ap-northeast-1")).toBe("Tokyo (ap-northeast-1)");
    expect(regionWords("xx-moon-1")).toBe("xx-moon-1");
  });

  it("offers the codes given, known ones in the table's order and the rest after", () => {
    const offered = regionsFor(["ap-northeast-1", "zz-west-1", "us-east-1"]).map((region) => region.code);
    expect(offered).toEqual(["us-east-1", "ap-northeast-1", "zz-west-1"]);
    expect(regionsFor([])).toBe(REGIONS);
  });
});

describe("finding a region", () => {
  it("finds one by city, country, flag or code, the best first", () => {
    expect(rankRegions(REGIONS, "tokyo").at(0)?.code).toBe("ap-northeast-1");
    expect(rankRegions(REGIONS, "japan").map((region) => region.code)).toEqual(["ap-northeast-1", "ap-northeast-3"]);
    expect(rankRegions(REGIONS, "de").at(0)?.code).toBe("eu-central-1");
    expect(rankRegions(REGIONS, "eu-west-2").at(0)?.code).toBe("eu-west-2");
    expect(rankRegions(REGIONS, "ap-s").every((region) => region.code.startsWith("ap-s"))).toBe(true);
  });

  it("finds a region by the city of a country-named one, and without accents", () => {
    expect(rankRegions(REGIONS, "dublin").at(0)?.code).toBe("eu-west-1");
    expect(rankRegions(REGIONS, "sao paulo").at(0)?.code).toBe("sa-east-1");
    expect(rankRegions(REGIONS, "montreal").at(0)?.code).toBe("ca-central-1");
  });

  it("needs every word to match", () => {
    expect(rankRegions(REGIONS, "united states oregon").map((region) => region.code)).toEqual(["us-west-2"]);
    expect(rankRegions(REGIONS, "tokyo paris")).toEqual([]);
  });

  it("reads the region out of an ARN, a console link or an endpoint", () => {
    expect(regionIn("arn:aws:lambda:eu-west-1:123456789012:function:etl")).toBe("eu-west-1");
    expect(regionIn("https://us-east-1.console.aws.amazon.com/lambda/home?region=ap-south-1#/functions")).toBe(
      "ap-south-1",
    );
    expect(regionIn("https://lambda.ap-southeast-2.amazonaws.com")).toBe("ap-southeast-2");
    expect(regionIn("arn:aws-us-gov:s3:us-gov-west-1:1:x")).toBe("us-gov-west-1");
    expect(regionIn("orders-etl")).toBeNull();
  });

  it("suggests the closest codes to one that isn't a region", () => {
    expect(closeRegions(REGIONS, "eu-west-9").map((region) => region.code)).toEqual([
      "eu-west-1",
      "eu-west-2",
      "eu-west-3",
    ]);
    expect(closeRegions(REGIONS, "ap-nowhere-1").at(0)?.code).toMatch(/^ap-/);
  });

  it("keeps the last three picked, newest first, and never every region", () => {
    expect(withRecent(["eu-west-1", "us-east-1"], "us-east-1")).toEqual(["us-east-1", "eu-west-1"]);
    expect(withRecent(["a-b-1", "c-d-1", "e-f-1"], "g-h-1")).toEqual(["g-h-1", "a-b-1", "c-d-1"]);
    expect(withRecent(["eu-west-1"], EVERY_REGION)).toEqual(["eu-west-1"]);
  });
});

describe("the picker's lines", () => {
  it("starts with every region, yours and recent ones, then each area", () => {
    const { groups } = pickerLines(REGIONS, { ...NOTHING, recent: ["eu-west-1"], allowAll: true });
    expect(groups[0]?.title).toBe("Suggested");
    expect(codes(groups[0]?.lines ?? [])).toEqual([EVERY_REGION, "us-east-1", "eu-west-1"]);
    expect(groups.slice(1).map((group) => group.title)).toEqual([
      "Americas",
      "Europe",
      "Asia Pacific",
      "Middle East & Africa",
    ]);
  });

  it("leaves out suggestions the list doesn't offer", () => {
    const offered = regionsFor(["eu-west-1"]);
    const { groups } = pickerLines(offered, { ...NOTHING, recent: ["ap-south-1"] });
    expect(groups.map((group) => group.title)).toEqual(["Europe"]);
  });

  it("puts a pasted ARN's region first", () => {
    const lines = pickerLines(REGIONS, { ...NOTHING, query: "arn:aws:lambda:eu-west-1:1:function:etl" });
    expect(lines.pasted).toBe("eu-west-1");
    expect(codes(lines.groups[0]?.lines ?? [])).toEqual(["eu-west-1"]);
  });

  it("offers a code it doesn't know as typed, and near ones for a typo", () => {
    const lines = pickerLines(REGIONS, { ...NOTHING, query: "eu-west-9" });
    expect(lines.missed).toBe("");
    expect(lines.groups.map((group) => group.title)).toEqual(["Use as typed", "Did you mean"]);
    expect(lines.groups[0]?.lines).toEqual([{ kind: "typed", code: "eu-west-9" }]);
  });

  it("says what was typed when nothing matches it", () => {
    const lines = pickerLines(REGIONS, { ...NOTHING, query: "atlantis" });
    expect(lines.missed).toBe("atlantis");
    expect(lines.groups).toEqual([]);
  });
});
