import { describe, expect, it } from "vitest";
import { cellLook, cellWords, filteredGroups, rowCount } from "./policyParts";
import type { AccessColumn, AccessGroup, AccessRow } from "./s3Types";

const READ: AccessColumn = { key: "Read", title: "Read", changes: false };
const WRITE: AccessColumn = { key: "Write", title: "Write", changes: true };

function row(name: string, group: string, cells: string[]): AccessRow {
  return {
    group,
    account: "1",
    name,
    text: name,
    kind: "role",
    cells,
    where: [],
    where_text: "",
    sids: ["#1"],
    tone: "",
  };
}

const GROUPS: AccessGroup[] = [
  { group: "this account", account: "1", counted: "2 roles", rows: [row("a", "this account", ["allow", "allow"])] },
  {
    group: "another account",
    account: "2",
    counted: "2 roles",
    rows: [row("b", "another account", ["allow", ""]), row("c", "another account", ["allow", "allow"])],
  },
];

describe("cellWords", () => {
  it("says what a cell allows and which statements say so", () => {
    expect(cellWords("allow", WRITE, ["#1", "Partner"])).toBe("Write: allowed (statement #1, Partner)");
    expect(cellWords("", READ, ["#1"])).toBe("Read: not allowed");
  });
});

describe("cellLook", () => {
  it("marks an allowed change apart from an allowed read", () => {
    expect(cellLook("allow", READ)).toBe("allow");
    expect(cellLook("allow", WRITE)).toBe("change");
    expect(cellLook("if", WRITE)).toBe("if");
    expect(cellLook("", WRITE)).toBe("none");
  });
});

describe("filteredGroups", () => {
  it("keeps every row with no filter", () => {
    expect(rowCount(filteredGroups(GROUPS, [READ, WRITE], "all"))).toBe(3);
  });

  it("keeps other accounts only", () => {
    const kept = filteredGroups(GROUPS, [READ, WRITE], "other");
    expect(kept.map((group) => group.account)).toEqual(["2"]);
  });

  it("keeps the principals that can change data, dropping a group left empty", () => {
    const kept = filteredGroups(GROUPS, [READ, WRITE], "changes");
    expect(kept.flatMap((group) => group.rows.map((each) => each.name))).toEqual(["a", "c"]);
  });
});
