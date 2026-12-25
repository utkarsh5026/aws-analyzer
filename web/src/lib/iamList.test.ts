import { describe, expect, test } from "vitest";
import type { ListedRole, RoleListing } from "../api/iam";
import {
  chipCounts,
  emptyWords,
  FIRST_CHIP,
  FIRST_SORT,
  heatOf,
  leadingRole,
  listAddress,
  matchesSearch,
  nextSorting,
  nextStep,
  offeredChips,
  placeWords,
  roleGroups,
  rolesAt,
  shownRoles,
  sortRoles,
  stepLines,
  usersWords,
} from "./iamList";

function role(name: string, over: Partial<ListedRole> = {}): ListedRole {
  return {
    name,
    arn: `arn:aws:iam::123456789012:role/${name}`,
    path: "/",
    owner: "yours",
    trusted: [{ kind: "service", name: "lambda.amazonaws.com", words: "Lambda", only: [], tone: "", means: "" }],
    can: "read S3",
    reach: [],
    exposure: "services",
    power: "look",
    policies: ["inline"],
    status: "Fine",
    tone: "ok",
    why: "",
    findings: [],
    last_used: null,
    created: null,
    is_admin: false,
    is_unused: false,
    is_shared: false,
    is_partly_read: false,
    rank: [0],
    ...over,
  };
}

const ROLES = [
  role("etl", { last_used: "2026-12-24T00:00:00Z" }),
  role("deploy", { tone: "bad", rank: [4], is_admin: true }),
  role("AWSServiceRoleForECS", { owner: "aws", tone: "idle" }),
  role("old", { tone: "warn", rank: [2], is_unused: true, last_used: "2025-12-24T00:00:00Z" }),
];

function listing(over: Partial<RoleListing> = {}): RoleListing {
  return { account: "123456789012", steps: ["list"], roles: ROLES, notes: [], read_at: "", ...over };
}

const names = (roles: ListedRole[]) => roles.map((each) => each.name);

describe("the views", () => {
  test("count what each keeps and leave out the ones that keep nothing", () => {
    const counts = chipCounts(ROLES);
    expect(counts).toEqual({ yours: 3, worth: 2, admin: 1, shared: 0, unused: 1, aws: 1 });
    expect(offeredChips(counts, FIRST_CHIP).map((chip) => chip.key)).toEqual([
      "yours",
      "worth",
      "admin",
      "unused",
      "aws",
    ]);
    expect(offeredChips(counts, "shared").some((chip) => chip.key === "shared")).toBe(true);
  });

  test("open on yours, the worst first", () => {
    expect(names(shownRoles(ROLES, { chip: FIRST_CHIP, text: "", sorting: FIRST_SORT }))).toEqual([
      "deploy",
      "old",
      "etl",
    ]);
  });
});

describe("the search", () => {
  test("finds a role by its name, its ARN, who uses it and what it can do", () => {
    for (const text of ["etl", "arn:aws:iam::123456789012:role/etl", "lambda s3"]) {
      expect(matchesSearch(ROLES[0] as ListedRole, text)).toBe(true);
    }
    expect(matchesSearch(ROLES[0] as ListedRole, "dynamodb")).toBe(false);
  });
});

describe("the order", () => {
  test("a click on a column sorts by it, and a second one turns it round", () => {
    const byUse = nextSorting(FIRST_SORT, "used");
    expect(names(sortRoles(ROLES, byUse)).slice(0, 2)).toEqual(["etl", "old"]);
    expect(nextSorting(byUse, "used").descending).toBe(false);
    expect(nextSorting(FIRST_SORT, "name")).toEqual({ column: "name", descending: false });
  });
});

test("who uses a role, in a line", () => {
  const [lambda] = (ROLES[0] as ListedRole).trusted;
  const users = ["Lambda", "ECS", "Glue"].map((words) => ({ ...lambda, words }) as ListedRole["trusted"][number]);
  expect(usersWords(role("a", { trusted: [] }))).toBe("nobody");
  expect(usersWords(role("a", { trusted: users.slice(0, 2) }))).toBe("Lambda and ECS");
  expect(usersWords(role("a", { trusted: users }))).toBe("Lambda and 2 more");
});

describe("reading it in steps", () => {
  test("the step after the ones done, and the tracker's lines", () => {
    expect(nextStep(listing())).toBe("policies");
    expect(nextStep(listing({ steps: ["list", "policies"] }))).toBeNull();
    expect(stepLines(["list"], "policies", false).map((line) => line.state)).toEqual(["done", "reading"]);
    expect(stepLines(["list"], "policies", true).map((line) => line.state)).toEqual(["done", "failed"]);
    expect(listAddress("list", true)).toBe("api/iam/roles?step=list&refresh=true");
  });

  test("an empty table says why", () => {
    expect(emptyWords(listing({ roles: [] }), "")).toBe("No roles in this account.");
    expect(emptyWords(listing(), "zzz")).toBe("No role matches 'zzz'.");
  });
});

describe("the map", () => {
  const place = { exposure: "anyone", power: "change" } as const;
  const open = role("open", { ...place });

  test("a cell holds its roles, never AWS's own, and narrows the list", () => {
    expect(names(rolesAt([...ROLES, open], place))).toEqual(["open"]);
    expect(names(rolesAt([role("aws", { owner: "aws" })], { exposure: "services", power: "look" }))).toEqual([]);
    const shown = shownRoles([...ROLES, open], { chip: FIRST_CHIP, text: "", sorting: FIRST_SORT, place });
    expect(names(shown)).toEqual(["open"]);
    expect(placeWords(place)).toBe("Anyone: change things");
  });

  test("the more it can do and the more open it is, the redder", () => {
    expect(heatOf({ exposure: "anyone", power: "anything" })).toBeGreaterThan(heatOf(place));
    expect(heatOf({ exposure: "services", power: "look" })).toBe(0);
    expect(heatOf(place, true)).toBeLessThan(heatOf(place));
  });
});

test("the list comes in two parts, unless it's sorted by something else", () => {
  expect(roleGroups(ROLES, FIRST_SORT).map((group) => [group.label, group.roles.length])).toEqual([
    ["Worth a look", 2],
    ["Nothing to fix", 2],
  ]);
  expect(roleGroups(ROLES, nextSorting(FIRST_SORT, "name"))).toHaveLength(1);
});

test("the map leads with the worst role that has a warning", () => {
  const finding = { level: "warn", headline: [], points: [] } as unknown as ListedRole["findings"][number];
  expect(leadingRole([...ROLES, role("open", { rank: [9], findings: [finding] })])?.name).toBe("open");
  expect(leadingRole(ROLES)).toBeUndefined();
});
