import { describe, expect, it } from "vitest";
import type { EcsPage, EcsTask, UsagePoint } from "../api/ecs";
import {
  chartTop,
  daysOf,
  deploysOn,
  ecsTabOf,
  pageAddress,
  ranWords,
  servicePage,
  taskLogAddress,
  taskTime,
  usagePath,
  verdictLinks,
} from "./ecs";
import { parseRoute } from "./route";

function point(hour: number, memory: number | null, cpu: number | null = 10): UsagePoint {
  const time = new Date(Date.UTC(2026, 11, 20, hour)).toISOString();
  return { time, cpu, cpu_most: cpu, memory, memory_most: memory };
}

function task(overrides: Partial<EcsTask> = {}): EcsTask {
  return {
    id: "abc",
    cluster: "prod",
    definition: "checkout-api:42",
    size: "",
    zone: "",
    title: "Running",
    tone: "ok",
    means: "",
    fix: "",
    said: "",
    exits: [],
    containers: ["app"],
    is_stopped: false,
    started: "2026-12-20T00:00:00Z",
    stopped: null,
    seconds: null,
    ...overrides,
  };
}

function page(tasks: EcsTask[], groups: string[] = []): EcsPage {
  return {
    service: { ref: "prod/checkout-api", log_groups: groups },
    days: 7,
    verdict: { headline: "", detail: "", tone: "bad" },
    tasks,
  } as unknown as EcsPage;
}

describe("addresses", () => {
  it("keeps a service's cluster in its page's address", () => {
    const route = parseRoute(servicePage("prod/checkout-api", "tasks", { task: "abc" }));
    expect(route.name).toBe("prod/checkout-api");
    expect(route.args).toEqual({ tab: "tasks", task: "abc" });
    expect(servicePage("prod/checkout-api", "overview", { days: { days: 7 } })).toBe(
      "#/ecs/@service/prod%2Fcheckout-api",
    );
  });

  it("reads the tab and the days, forgiving both", () => {
    expect(ecsTabOf({ tab: "events" }).label).toBe("Events");
    expect(ecsTabOf({ tab: "nope" }).key).toBe("overview");
    expect([daysOf({}), daysOf({ days: "2" }), daysOf({ days: "90" }), daysOf({ days: "x" })]).toEqual([
      { days: 7 },
      { days: 2 },
      { days: 7 },
      { days: 7 },
    ]);
  });

  it("asks the server for a page and a task's lines", () => {
    expect(pageAddress("prod/a", { days: 7 }, true)).toBe("api/ecs/service?ref=prod%2Fa&days=7&refresh=true");
    expect(taskLogAddress({ id: "abc", cluster: "prod" })).toBe("api/ecs/task-log?cluster=prod&task=abc");
  });
});

describe("verdictLinks", () => {
  it("leads to the newest failure's lines", () => {
    const [first] = verdictLinks(page([task(), task({ id: "dead", is_stopped: true, tone: "bad" })]));
    expect(first?.href).toContain("task=dead");
  });

  it("leads to the events when nothing failed, and to its logs when it keeps some", () => {
    const links = verdictLinks(page([task({ is_stopped: true, tone: "" })], ["/ecs/checkout-api"]));
    expect(links.map((link) => link.label)).toEqual(["Events", "All its logs"]);
  });
});

describe("the chart", () => {
  it("shows the limit once a number comes near it", () => {
    expect(chartTop([point(0, 12)])).toBe(25);
    expect(chartTop([point(0, 40)])).toBe(50);
    expect(chartTop([point(0, 61)])).toBe(100);
    expect(chartTop([point(0, 20, 180)])).toBe(200);
  });

  it("breaks a line where an hour has no number", () => {
    const line = usagePath(
      [point(0, 10), point(1, 20), point(2, null), point(3, 30)],
      "memory_most",
      (index) => index,
      (percent) => percent,
    );
    expect(line).toBe("M0.0,10.0L1.0,20.0M3.0,30.0");
  });

  it("marks only the deployments that began inside it", () => {
    const deployment = { definition: "a:2", created: "2026-12-20T05:00:00Z" };
    const older = { definition: "a:1", created: "2026-12-01T00:00:00Z" };
    const deploys = deploysOn([point(0, 1), point(10, 1)], [deployment, older] as never);
    expect(deploys).toEqual([{ place: 0.5, label: "a:2" }]);
  });
});

describe("a task's time", () => {
  it("says how long it ran, or that it never started", () => {
    const now = Date.parse("2026-12-20T03:20:00Z");
    expect(taskTime(task(), now)).toBe("up 3 h 20 min");
    expect(taskTime(task({ is_stopped: true, seconds: 42 }), now)).toBe("ran 42 s");
    expect(taskTime(task({ is_stopped: true, started: null }), now)).toBe("never started");
    expect(ranWords(172_800)).toBe("2 days");
  });
});
