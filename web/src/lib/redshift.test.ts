import { describe, expect, it } from "vitest";
import type { HourUse, WarehousePage } from "../api/redshift";
import {
  daysOf,
  hourPath,
  idleStretches,
  limitWords,
  pageAddress,
  rpuTop,
  shareWords,
  stagesInOrder,
  storedWords,
  tabsFor,
  verdictLinks,
  warehousePage,
  warehouseTabOf,
} from "./redshift";
import { parseRoute } from "./route";

function hour(connections: number | null, overrides: Partial<HourUse> = {}): HourUse {
  return {
    time: "2026-12-20T00:00:00Z",
    cpu: 10,
    disk: 50,
    connections,
    health: 1,
    rpu_hours: null,
    capacity: null,
    storage_mb: null,
    ...overrides,
  };
}

function page(ref: string, label: string, stages = [{ key: "QueryWaiting", label: "", amount: 1, share: 1 }]) {
  return { warehouse: { ref }, days: 7, verdict: { label }, stages } as unknown as WarehousePage;
}

describe("addresses", () => {
  it("keeps a warehouse's kind in its page's address", () => {
    const route = parseRoute(warehousePage("cluster/orders-dw", "queries", { days: 14 }));
    expect(route.name).toBe("cluster/orders-dw");
    expect(route.args).toEqual({ tab: "queries", since: "14d" });
    expect(warehousePage("serverless/dev", "overview")).toBe("#/redshift/@warehouse/serverless%2Fdev");
  });

  it("asks the server for the days in range, else for a week", () => {
    expect(daysOf({ days: "3" })).toEqual({ days: 3 });
    expect(daysOf({ days: "90" })).toEqual({ days: 7 });
    expect(pageAddress("cluster/a", { days: 3 }, true)).toBe(
      "api/redshift/warehouse?ref=cluster%2Fa&days=3&refresh=true",
    );
  });

  it("leaves Events out for a workgroup, and opens the Overview for a tab there isn't", () => {
    expect(tabsFor("serverless/dev").map((tab) => tab.key)).toEqual(["overview", "queries", "settings"]);
    expect(warehouseTabOf({ tab: "nope" }).key).toBe("overview");
  });
});

describe("the verdict's button", () => {
  it("opens the queries when they wait, and the events when it's down", () => {
    expect(verdictLinks(page("cluster/a", "Queries wait"))[0]).toMatchObject({ isPrimary: true });
    expect(verdictLinks(page("cluster/a", "Down"))[0]?.label).toBe("Events");
    expect(verdictLinks(page("cluster/a", "Paused", []))).toEqual([]);
  });
});

describe("words", () => {
  it("writes shares and sizes as they're read", () => {
    expect([0.348, 0.004, 0, null].map(shareWords)).toEqual(["35%", "under 1%", "0%", "—"]);
    expect([582.4, 6717, null].map(storedWords)).toEqual(["582 GB", "6.6 TB", "—"]);
  });

  it("says what a usage limit does", () => {
    const limit = { id: "a", amount: 200, period: "weekly", breach_action: "deactivate", used: 200 };
    expect(limitWords(limit)).toBe("200 RPU-hours a week, then its queries are turned off");
  });
});

describe("the chart", () => {
  it("joins the hours nobody was connected, not those CloudWatch says nothing of", () => {
    expect(idleStretches([hour(0), hour(0), hour(2), hour(null), hour(0)])).toEqual([
      { from: 0, to: 2 },
      { from: 4, to: 5 },
    ]);
  });

  it("breaks a line where an hour has no number", () => {
    const hours = [hour(1), hour(1), hour(1, { cpu: null }), hour(1)];
    expect(hourPath(hours, "cpu", Number, Number)).toBe("M0.0,10.0L1.0,10.0M3.0,10.0");
  });

  it("ends the axis on a round number over the highest hour", () => {
    expect(rpuTop([hour(1, { rpu_hours: 33 })])).toBe(40);
    expect(rpuTop([hour(1, { rpu_hours: 0.7 })])).toBeCloseTo(0.8);
    expect(rpuTop([hour(1)])).toBe(1);
  });

  it("puts waiting first, then the largest", () => {
    const stage = (key: string, share: number) => ({ key, label: key, amount: 1, share });
    const stages = [stage("QueryPlanning", 0.1), stage("QueryWaiting", 0.2), stage("QueryExecutingRead", 0.7)];
    expect(stagesInOrder({ stages }).map((each) => each.key)).toEqual([
      "QueryWaiting",
      "QueryExecutingRead",
      "QueryPlanning",
    ]);
  });
});
