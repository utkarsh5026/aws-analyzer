import { describe, expect, test } from "vitest";
import type { RolePage, RoleUsage, ServiceReach, Trusted } from "../api/iam";
import {
  checkAddress,
  checkPage,
  firstOf,
  isUnlimited,
  isUnused,
  levelSteps,
  readRefusal,
  reallyUsed,
  roleAddress,
  rolePage,
  roleTabOf,
  serviceCode,
  sessionWords,
  suggestedChecks,
  trackPlace,
  usedWords,
  verdictLinks,
  whereWords,
} from "./iam";

const NOW = Date.parse("2026-12-25T12:00:00Z");

function reach(prefix: string, over: Partial<ServiceReach> = {}): ServiceReach {
  return {
    prefix,
    title: prefix.toUpperCase(),
    level: "read",
    where: [`acme-${prefix}`],
    is_everywhere: false,
    actions: [`${prefix}:GetThing`],
    resources: [`arn:aws:${prefix}:::acme`],
    only: [],
    policies: ["inline"],
    all_but: [],
    ...over,
  };
}

function trusted(over: Partial<Trusted> = {}): Trusted {
  return { kind: "service", name: "lambda.amazonaws.com", words: "Lambda", only: [], tone: "", means: "", ...over };
}

function page(over: Partial<RolePage> = {}): RolePage {
  return { role: { name: "etl" }, trusted: [trusted()], reach: [reach("s3")], ...over } as RolePage;
}

const USAGE = {
  used: [{ prefix: "s3", name: "Amazon S3", last_used: "2026-12-25T10:00:00Z", region: "us-east-1" }],
  unused: [
    { prefix: "sqs", name: "Amazon SQS", last_used: null, region: "" },
    { prefix: "sns", name: "Amazon SNS", last_used: "2026-06-25T10:00:00Z", region: "us-east-1" },
  ],
} as unknown as RoleUsage;

describe("addresses", () => {
  test("a role's page, its tabs and a question asked of it", () => {
    expect(rolePage("etl")).toBe("#/iam/@role/etl");
    expect(rolePage("etl", "overview")).toBe("#/iam/@role/etl");
    expect(rolePage("etl", "trust")).toBe("#/iam/@role/etl?tab=trust");
    expect(checkPage("etl", "s3:GetObject")).toBe("#/iam/@role/etl?tab=check&actions=s3%3AGetObject");
    expect(roleTabOf({ tab: "check" }).key).toBe("check");
    expect(roleTabOf({ tab: "nope" }).key).toBe("overview");
  });

  test("what the server is asked", () => {
    expect(roleAddress("etl", "usage", true)).toBe("api/iam/usage?name=etl&refresh=true");
    expect(checkAddress("etl", "s3:GetObject", "")).toBe("api/iam/check?name=etl&actions=s3%3AGetObject");
  });
});

describe("the map", () => {
  test("a side keeps the first and counts the rest", () => {
    expect(firstOf([1, 2, 3], 2)).toEqual({ shown: [1, 2], more: 1 });
    expect(firstOf([1], 2).more).toBe(0);
  });

  test("a service's badge, and none for a person", () => {
    expect(serviceCode(trusted())).toBe("lambda");
    expect(serviceCode(trusted({ kind: "account", name: "arn:aws:iam::1:root" }))).toBe("");
  });

  test("a role that may do anything also shows what it really uses", () => {
    const anything = reach("*", { level: "everything", is_everywhere: true });
    expect(reallyUsed(page({ reach: [anything] }), USAGE).map((use) => use.prefix)).toEqual(["s3"]);
    expect(reallyUsed(page(), USAGE)).toEqual([]);
  });

  test("everything on everything has no limit, unless a condition is one", () => {
    const anything = reach("s3", { level: "everything", is_everywhere: true });
    expect(isUnlimited(anything)).toBe(true);
    expect(isUnlimited({ ...anything, only: ["from vpc-1"] })).toBe(false);
    expect(levelSteps("everything")).toBe(4);
  });

  test("where, and when it was used, in words", () => {
    expect(whereWords(reach("s3", { where: ["a", "b", "c"] }))).toBe("a and 2 more");
    expect(whereWords(reach("s3", { is_everywhere: true }))).toBe("anything there");
    expect(usedWords("s3", USAGE, NOW)).toBe("2 h ago");
    expect(usedWords("sqs", USAGE, NOW)).toBe("never");
    expect(usedWords("iam", USAGE, NOW)).toBe("");
    expect(isUnused("sqs", USAGE)).toBe(true);
  });

  test("a use's place on the track of 90 days", () => {
    expect(trackPlace("2026-12-25T12:00:00Z", NOW)).toBe(100);
    expect(trackPlace("2026-11-10T12:00:00Z", NOW)).toBe(50);
    expect(trackPlace("2026-06-25T10:00:00Z", NOW)).toBeNull();
    expect(trackPlace(null, NOW)).toBeNull();
  });
});

describe("the verdict's buttons", () => {
  test("lead with who can use it when that's the problem", () => {
    expect(verdictLinks(page())[0]?.label).toBe("What it can do");
    expect(verdictLinks(page({ trusted: [trusted({ tone: "bad" })] }))[0]?.label).toBe("Who can use it");
  });
});

describe("asking the simulator", () => {
  test("an AccessDenied error fills in the question and says whose it is", () => {
    const error =
      "User: arn:aws:sts::123456789012:assumed-role/etl/session is not authorized to perform: s3:PutObject on resource: " +
      '"arn:aws:s3:::acme-raw/a.csv" because no identity-based policy allows the s3:PutObject action';
    expect(readRefusal(error)).toEqual({
      action: "s3:PutObject",
      resource: "arn:aws:s3:::acme-raw/a.csv",
      role: "etl",
    });
    expect(readRefusal("s3:PutObject")).toBeNull();
  });

  test("suggests whole actions its policies name, on things without a wildcard", () => {
    const wild = reach("sqs", { actions: ["sqs:*"] });
    const open = reach("logs", { resources: ["*"] });
    expect(suggestedChecks(page({ reach: [reach("s3"), wild, open] }))).toEqual([
      { action: "s3:GetThing", resource: "arn:aws:s3:::acme" },
      { action: "logs:GetThing", resource: "" },
    ]);
  });
});

test("how long a session lasts", () => {
  expect(sessionWords(3600)).toBe("1 hour");
  expect(sessionWords(43200)).toBe("12 hours");
  expect(sessionWords(5400)).toBe("90 min");
});
