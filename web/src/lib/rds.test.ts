import { describe, expect, it } from "vitest";
import type { DatabasePage, HourUse, Limit, LoadPage, PageMember } from "../api/rds";
import {
  amountWords,
  ceilingOf,
  clockTicks,
  connectCommand,
  databasePage,
  databaseTabOf,
  eventMarks,
  eventTone,
  forecastHours,
  latencyWords,
  limitShown,
  limitStory,
  limitsInOrder,
  linePath,
  linesOf,
  loadAddress,
  loadBands,
  loadCeiling,
  loadWindowOf,
  pageAddress,
  peakOf,
  rateWords,
  sessionsWords,
  supportWords,
  usedIn,
  verdictLinks,
  waitColour,
  waitShares,
  waitsOf,
} from "./rds";
import { parseRoute } from "./route";

const GB = 1024 ** 3;

function limit(key: Limit["key"], share: number, tone = "ok"): Limit {
  return { key, label: key, member: "orders-db", share, says: "", tone, days: null, warns_at: 0.9 };
}

function hour(overrides: Partial<HourUse> = {}): HourUse {
  return { cpu: 10, reads: 100, writes: 50, disk_free: 20 * GB, memory_free: 2 * GB, ...overrides } as HourUse;
}

const member = {
  name: "orders-db",
  most_iops: 3000,
  memory_gb: 8,
  most_connections: null,
  limits: [limit("cpu", 0.1), limit("storage", 0.8)],
  hours: [hour(), hour({ cpu: null })],
} as PageMember;

function page(label = "Healthy", database = {}): DatabasePage {
  return {
    database: { ref: "instance/orders-db", storage: { size_gb: 100 }, most_acus: null, is_stopped: false, ...database },
    verdict: { label },
    members: [member],
  } as unknown as DatabasePage;
}

describe("addresses", () => {
  it("keeps a database's kind and what's picked in its page's address", () => {
    const route = parseRoute(databasePage("cluster/checkout", "queries", { member: "checkout-2" }));
    expect(route.name).toBe("cluster/checkout");
    expect(route.args).toEqual({ tab: "queries", member: "checkout-2" });
    expect(databasePage("instance/a", "", { look: "cpu" })).toBe("#/rds/@database/instance%2Fa?look=cpu");
    expect(databaseTabOf({ tab: "nope" }).key).toBe("overview");
  });

  it("asks the server for the page and its load", () => {
    expect(pageAddress("instance/a", { days: 7 }, true)).toBe("api/rds/database?ref=instance%2Fa&days=7&refresh=true");
    expect(loadAddress("cluster/a", "a-1")).toBe("api/rds/load?ref=cluster%2Fa&member=a-1");
  });

  it("reads the queries for the time picked, a week of it at most", () => {
    const now = new Date("2026-12-01T15:20:00Z");
    expect(loadWindowOf({}, now)).toEqual({ kind: "recent", since: "24h" });
    expect(loadWindowOf({ since: "6h" }, now)).toEqual({ kind: "recent", since: "6h" });
    expect(loadWindowOf({ since: "14d" }, now)).toEqual({ kind: "recent", since: "7d" });
    const longer = loadWindowOf({ since: "2026-11-01", until: "2026-11-12" }, now);
    expect(longer).toEqual({ kind: "span", from: "2026-11-06", to: "2026-11-12" });
    expect(loadAddress("cluster/a", "a-1", longer, now)).toContain("until=2026-11-13T00%3A00%3A00Z");
  });
});

describe("the verdict's button", () => {
  it("opens the queries when they're likely why, the events when it's down, nothing when it's stopped", () => {
    expect(verdictLinks(page("CPU busy"))[0]).toMatchObject({ label: "Find what uses it", isPrimary: true });
    expect(verdictLinks(page("Healthy"))[0]).toMatchObject({ label: "Queries", isPrimary: false });
    expect(verdictLinks(page("Down"))[0]?.label).toBe("Events");
    expect(verdictLinks(page("Stopped", { is_stopped: true }))).toEqual([]);
  });
});

describe("the limits", () => {
  it("shows the one asked for, else the one that's off, else the most used", () => {
    const limits = [limit("cpu", 0.9), limit("storage", 0.8, "warn")];
    expect(limitShown(limits, "cpu")?.key).toBe("cpu");
    expect(limitShown(limits, "")?.key).toBe("storage");
    expect(limitShown([limit("cpu", 0.2), limit("memory", 0.6)], "nope")?.key).toBe("memory");
    expect(limitShown([], "")).toBeUndefined();
  });

  it("works out what's used from what's free", () => {
    expect(usedIn(hour(), "storage", page(), member)).toBe(80);
    expect(usedIn(hour(), "memory", page(), member)).toBe(6);
    expect(usedIn(hour(), "speed", page(), member)).toBe(150);
    expect(usedIn(hour({ disk_free: null }), "storage", page(), member)).toBeNull();
    expect(ceilingOf("speed", page(), member)).toBe(3000);
  });

  it("draws a line per instance that has the limit, broken where an hour has no number", () => {
    expect(linesOf(page(), "cpu")[0]?.values).toEqual([10, null]);
    expect(linesOf(page(), "connections")).toEqual([]);
    expect(linePath([1, 2, null, 3], Number, Number)).toBe("M0.0,1.0L1.0,2.0M3.0,3.0");
  });

  it("puts what's off first, then the most used", () => {
    const limits = [limit("cpu", 0.95), limit("memory", 0.5), limit("storage", 0.8, "warn")];
    expect(limitsInOrder(limits).map((each) => each.key)).toEqual(["storage", "cpu", "memory"]);
  });

  it("draws the days to come only for a disk that fills soon", () => {
    const filling = { ...limit("storage", 0.9, "warn"), days: 6 };
    expect(forecastHours(filling)).toBe(144);
    expect(forecastHours({ ...filling, days: 60 })).toBe(0);
    expect(forecastHours({ ...filling, tone: "ok" })).toBe(0);
    expect(limitStory(filling, "2026-12-26T12:00:00Z")).toContain("Full around Friday, Jan 1");
    expect(limitStory(limit("cpu", 0.2), "")).toBe("Its CPU keeps up");
  });

  it("finds the peak, and the hour of each event worth a mark", () => {
    expect(peakOf([{ member, values: [1, null, 5, 2] }])).toEqual({ index: 2, value: 5 });
    expect(peakOf([{ member, values: [null, 0] }])).toBeNull();
    const hours = ["00", "01", "02"].map((at) => hour({ time: `2026-12-20T${at}:00:00Z` }));
    const event = (time: string, category: string) => ({ time, source: "", message: "", categories: [category] });
    const events = [
      event("2026-12-20T01:20:00Z", "failover"),
      event("2026-12-20T01:30:00Z", "backup"),
      event("2026-12-19T01:30:00Z", "failure"),
    ];
    expect(eventMarks(events, hours).map((mark) => mark.index)).toEqual([1]);
  });
});

describe("the load", () => {
  const waits = [
    { name: "IO:Read", says: "Disk", load: 3 },
    { name: "CPU", says: "CPU", load: 1 },
  ];
  const query = { load: 4, share: 0.8, waits };
  const load = {
    queries: [query, { load: 1, share: 0.2, waits: [{ name: "IO:Write", says: "Disk", load: 1 }] }],
  } as LoadPage;

  it("adds up the waits by what they mean, the largest first", () => {
    expect(waitsOf(load)).toEqual([
      { says: "Disk", load: 4 },
      { says: "CPU", load: 1 },
    ]);
    const shares = waitShares(query as never, waitsOf(load));
    expect(shares.map((part) => part.says)).toEqual(["Disk", "CPU"]);
    expect(shares[0]?.share).toBeCloseTo(0.6);
  });

  it("stacks the waits and keeps the vCPUs' line on the chart", () => {
    const history = {
      minutes: 60,
      times: ["2026-12-20T11:00:00", "2026-12-20T12:00:00"],
      waits: [
        { says: "Disk", values: [1, 2] },
        { says: "CPU", values: [0.5, 1] },
      ],
      peak: { load: 3, at: "2026-12-20T12:00:00", hours_over: 1 },
    };
    const [disk, cpu] = loadBands(history);
    expect([disk?.from, disk?.to, cpu?.from, cpu?.to]).toEqual([
      [0, 0],
      [1, 2],
      [1, 2],
      [1.5, 3],
    ]);
    expect(loadCeiling(history, 2)).toBeCloseTo(3.45);
    expect(loadCeiling(history, 8)).toBeCloseTo(9.2);
    expect(clockTicks(history.times, 6)).toEqual([{ index: 1, label: "12:00" }]);
  });

  it("gives an unknown wait a quiet colour and small loads two digits", () => {
    expect(waitColour("Sleeping")).toBe("var(--line-2)");
    expect([0.929, 12.44].map(sessionsWords)).toEqual(["0.93", "12.4"]);
  });
});

describe("words", () => {
  it("writes rates, times and amounts as they're read", () => {
    expect([41, 0.5, 0.02, 0.0001, null].map(rateWords)).toEqual([
      "41 a second",
      "30 a minute",
      "1 a minute",
      "9 a day",
      "—",
    ]);
    expect([0.62, 22.6, 6100, null].map(latencyWords)).toEqual(["0.6 ms", "23 ms", "6.1 s", "—"]);
    expect([amountWords(1450.4, "speed"), amountWords(7.25, "memory")]).toEqual(["1,450/s", "7.3 GB"]);
  });

  it("tones an event by RDS's own category", () => {
    expect([["failure"], ["failover"], ["backup"], []].map(eventTone)).toEqual(["bad", "warn", "idle", "idle"]);
  });

  it("says where a version is in its support", () => {
    const support = { major: "5.7", standard_ends: "2024-02-29", extended_starts: null, extended_ends: "2027-02-28" };
    expect(supportWords(support, new Date("2023-01-01"))?.tone).toBe("ok");
    expect(supportWords(support, new Date("2026-01-01"))?.label).toBe("Extended Support, billed");
    expect(supportWords(support, new Date("2028-01-01"))?.label).toBe("Out of support");
    expect(supportWords(null, new Date())).toBeNull();
  });

  it("connects with the engine's own client", () => {
    const database = { endpoint: "db.x", port: 5432, first_database: "shop" };
    expect(connectCommand({ ...database, engine: "aurora-postgresql" } as never)).toContain('psql "host=db.x');
    expect(connectCommand({ ...database, engine: "mariadb" } as never)).toBe("mysql -h db.x -P 5432 -u <user> -p shop");
    expect(connectCommand({ ...database, engine: "oracle-ee" } as never)).toBe("");
    expect(connectCommand({ ...database, endpoint: "", engine: "mysql" } as never)).toBe("");
  });
});
