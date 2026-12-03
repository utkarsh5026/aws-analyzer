import { describe, expect, it } from "vitest";
import type { RankedFile } from "../api/s3ranked";
import {
  ageLabel,
  askedCount,
  barShare,
  classParts,
  classWords,
  dayLabel,
  fileGroups,
  fileType,
  isRankingCommand,
  rankedAddress,
} from "./ranked";

const NOW = Date.parse("2026-12-03T12:00:00Z");

function file(key: string, modified: string, size = 10): RankedFile {
  return {
    uri: `s3://b/${key}`,
    key,
    name: key.split("/").at(-1) ?? key,
    folder: "",
    size,
    modified,
    storage_class: "STANDARD",
    cost_month: 0,
    is_stale: false,
    looks_unfinished: false,
  };
}

describe("ranked", () => {
  it("knows the commands it draws", () => {
    expect(isRankingCommand("s3", "largest")).toBe(true);
    expect(isRankingCommand("s3", "ls")).toBe(false);
    expect(isRankingCommand("dynamodb", "newest")).toBe(false);
  });

  it("builds the address and reads the count", () => {
    expect(rankedAddress("s3://b/x/", "oldest", 5)).toBe("/api/s3/ranked?uri=s3%3A%2F%2Fb%2Fx%2F&ranking=oldest&n=5");
    expect(askedCount("7")).toBe(7);
    expect(askedCount("")).toBe(20);
    expect(askedCount("-1")).toBe(20);
  });

  it("names types and classes", () => {
    expect(fileType("a.json.gz")).toBe("gz");
    expect(fileType("README")).toBe("");
    expect(fileType(".env")).toBe("");
    expect(classWords("STANDARD_IA")).toBe("Standard-IA");
    expect(classWords("NEW_CLASS")).toBe("new class");
  });

  it("gives every file a bar", () => {
    expect(barShare(50, 100)).toBe(0.5);
    expect(barShare(0, 100)).toBe(0.02);
    expect(barShare(0, 0)).toBe(0.02);
  });

  it("splits the classes into shares", () => {
    const parts = classParts([
      { storage_class: "STANDARD", files: 3, size: 300 },
      { storage_class: "GLACIER", files: 1, size: 100 },
    ]);
    expect(parts.map((part) => part.share)).toEqual([0.75, 0.25]);
    expect(parts[1]?.tone).toBe("archive");
  });

  it("labels days and ages", () => {
    expect(dayLabel("2026-12-03T01:00:00Z", NOW)).toBe("Today");
    expect(dayLabel("2026-12-02T23:00:00Z", NOW)).toBe("Yesterday");
    expect(dayLabel("2026-11-30T10:00:00Z", NOW)).toBe("Mon 30 Nov");
    expect(ageLabel("2026-10-01T00:00:00Z", NOW)).toBe("Under 6 months");
    expect(ageLabel("2026-03-01T00:00:00Z", NOW)).toBe("6 to 12 months");
    expect(ageLabel("2025-06-01T00:00:00Z", NOW)).toBe("1 to 2 years");
    expect(ageLabel("2021-06-01T00:00:00Z", NOW)).toBe("Over 3 years");
  });

  it("groups the newest by day and keeps their order", () => {
    const files = [
      file("a", "2026-12-03T11:00:00Z", 1),
      file("b", "2026-12-03T09:00:00Z", 2),
      file("c", "2026-12-01T09:00:00Z", 4),
    ];
    const groups = fileGroups(files, "newest", NOW);
    expect(groups.map((group) => [group.label, group.first, group.files.length, group.size])).toEqual([
      ["Today", 1, 2, 3],
      ["Tue 1 Dec", 3, 1, 4],
    ]);
    expect(fileGroups(files, "largest", NOW)).toHaveLength(1);
  });
});
