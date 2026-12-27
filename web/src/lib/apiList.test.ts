import { describe, expect, it } from "vitest";
import type { ApiList, ListedApi } from "../api/apiList";
import {
  bannerTarget,
  chipCounts,
  dayBars,
  FIRST_SORT,
  kindsWords,
  leadingApi,
  limitMeter,
  listAddress,
  listPage,
  matchesSearch,
  nextSorting,
  nextStep,
  noMeterWords,
  offeredChips,
  parseRemembered,
  shareWords,
  shownApis,
  sortApis,
  stepLines,
  worthALook,
} from "./apiList";

function api(name: string, overrides: Partial<ListedApi> = {}): ListedApi {
  return {
    id: `${name}-id`,
    name,
    kind: "REST",
    kind_label: "REST",
    description: "",
    created: "2026-11-01T10:00:00Z",
    stages: ["prod"],
    routes: 3,
    open_routes: 0,
    auth: "IAM",
    functions: [],
    has_access_log: true,
    status: "Healthy",
    tone: "ok",
    why: "",
    headline: "",
    warnings: 0,
    findings: [],
    requests: 1000,
    errors_4xx: 0,
    errors_5xx: 0,
    rate_4xx: 0,
    rate_5xx: 0,
    p95_ms: 200,
    latency_ms: 80,
    limit_ms: 29000,
    monthly_cost: 1.5,
    cost_note: "",
    trend: [],
    rank: [0, 0, 0, 1000],
    read_error: "",
    ...overrides,
  };
}

const failing = api("orders-api", {
  status: "Failing",
  tone: "bad",
  rate_5xx: 0.029,
  errors_5xx: 61203,
  p95_ms: 24400,
  warnings: 2,
  rank: [3, 2, 61203, 2104550],
  findings: [
    {
      level: "warn",
      message: "orders-api returns 5xx on 2.9% of calls: see errors('orders-api').",
      headline: [],
      points: [],
      actions: [{ command: "errors", args: ["orders-api"], kwargs: {}, call: "errors('orders-api')", cli: false }],
    },
  ],
});
const open = api("partner-api", {
  kind: "HTTP",
  kind_label: "HTTP",
  status: "Open to anyone",
  tone: "bad",
  open_routes: 2,
  auth: "none on 2 routes",
  limit_ms: 30000,
  rank: [3, 1, 180, 180313],
});
const unused = api("legacy-v1", {
  status: "Not used",
  tone: "idle",
  requests: 0,
  rate_5xx: null,
  p95_ms: null,
  rank: [0, 0, 0, 0],
});
const socket = api("chat-ws", {
  kind: "WEBSOCKET",
  kind_label: "WebSocket",
  status: "Untraced",
  tone: "warn",
  has_access_log: false,
  p95_ms: null,
  functions: ["chat-handler"],
  rank: [2, 0, 1024, 512830],
});
const healthy = api("search-api", { kind: "HTTP", kind_label: "HTTP", auth: "JWT", stages: ["$default"] });
const all = [healthy, unused, socket, open, failing];

describe("views", () => {
  it("counts what each keeps and offers only the ones that keep something", () => {
    const counts = chipCounts(all);
    expect(counts).toMatchObject({ all: 5, failing: 1, open: 1, slow: 1, nologs: 1, unused: 1 });
    expect(offeredChips({ ...counts, unused: 0 }, "all").map((chip) => chip.key)).not.toContain("unused");
    expect(offeredChips({ ...counts, unused: 0 }, "unused").map((chip) => chip.key)).toContain("unused");
  });

  it("counts the ones worth a look by their tone", () => {
    expect(worthALook(all)).toBe(3);
  });
});

describe("search", () => {
  it("finds a word in the name, stages, who may call it or the functions it calls", () => {
    expect(matchesSearch(open, "partner none")).toBe(true);
    expect(matchesSearch(socket, "chat-handler")).toBe(true);
    expect(matchesSearch(healthy, "$default jwt")).toBe(true);
    expect(matchesSearch(healthy, "cognito")).toBe(false);
  });
});

describe("sorting", () => {
  it("puts problems first, then sorts a column largest first and turns on a second click", () => {
    expect(shownApis(all, { chip: "all", text: "", sorting: FIRST_SORT }).map((each) => each.name)).toEqual([
      "orders-api",
      "partner-api",
      "chat-ws",
      "search-api",
      "legacy-v1",
    ]);
    const byCalls = nextSorting(FIRST_SORT, "calls");
    expect(byCalls).toEqual({ column: "calls", descending: true });
    expect(nextSorting(byCalls, "calls").descending).toBe(false);
    expect(nextSorting(FIRST_SORT, "name").descending).toBe(false);
  });

  it("puts an API with nothing for the column last either way", () => {
    const slowest = sortApis(all, { column: "slowest", descending: true }).map((each) => each.name);
    expect(slowest[0]).toBe("orders-api");
    expect(slowest.slice(-2).sort()).toEqual(["chat-ws", "legacy-v1"]);
    const fastest = sortApis(all, { column: "slowest", descending: false }).map((each) => each.name);
    expect(fastest.slice(-2).sort()).toEqual(["chat-ws", "legacy-v1"]);
  });
});

describe("numbers in words", () => {
  it("says shares of calls", () => {
    expect(shareWords(0.029)).toBe("2.9%");
    expect(shareWords(0.0004)).toBe("<0.1%");
    expect(shareWords(0)).toBe("0.0%");
    expect(shareWords(null)).toBe("—");
  });

  it("says how close the slowest calls come to the time limit", () => {
    expect(limitMeter(failing)).toEqual({ share: 24400 / 29000, tone: "bad", took: "24.4 s", words: "5 s to spare" });
    expect(limitMeter(healthy)).toMatchObject({ tone: "", words: "1% of it", took: "200 ms" });
    expect(limitMeter(socket)).toBeNull();
    expect(noMeterWords(socket)).toBe("no time limit");
    expect(limitMeter(unused)).toBeNull();
    expect(noMeterWords(unused)).toBe("—");
  });

  it("draws a bar a day, the busiest full height, a day's errors taller than their share", () => {
    const bars = dayBars([
      [100, 0],
      [50, 1],
      [0, 0],
    ]);
    expect(bars[0]).toEqual({ calls: 1, failed: 0 });
    expect(bars[1]?.calls).toBe(0.5);
    expect(bars[1]?.failed).toBeCloseTo(0.08);
    expect(bars[2]).toEqual({ calls: 0, failed: 0 });
  });

  it("says the kinds of APIs in a line", () => {
    expect(kindsWords(all)).toBe("2 HTTP, 2 REST, 1 WebSocket");
    expect(kindsWords([failing, healthy, unused])).toBe("2 REST, 1 HTTP");
  });
});

describe("the banner", () => {
  it("leads with the worst API that has a warning, its button to the tab its call names", () => {
    expect(leadingApi(all)?.name).toBe("orders-api");
    expect(bannerTarget(failing)).toBe("#/apigateway/@api/orders-api?tab=errors");
    expect(leadingApi([healthy, unused])).toBeUndefined();
  });
});

describe("reading", () => {
  const listing: ApiList = {
    region: "us-east-1",
    steps: ["list"],
    days: 7,
    until: null,
    apis: all,
    notes: [],
    metrics_read: 0,
    read_cost: 0,
    read_at: "2026-12-13T10:00:00Z",
    from_memory: false,
  };

  it("reads the steps in turn", () => {
    expect(nextStep(listing)).toBe("numbers");
    expect(nextStep({ ...listing, steps: ["list", "numbers"] })).toBeNull();
    expect(stepLines(["list"], "numbers", false).map((line) => line.state)).toEqual(["done", "reading"]);
    expect(stepLines([], "list", true)[0]?.state).toBe("failed");
  });

  it("asks for each step, and for the list again on refresh", () => {
    expect(listAddress("numbers")).toBe("api/apigateway/apis?step=numbers");
    expect(listAddress("list", true)).toBe("api/apigateway/apis?step=list&refresh=true");
    expect(listPage()).toBe("#/apigateway/apis");
  });

  it("takes back a remembered list and refuses anything else", () => {
    expect(parseRemembered(JSON.stringify(listing))?.apis).toHaveLength(5);
    expect(parseRemembered("{not json")).toBeNull();
    expect(parseRemembered(JSON.stringify({ apis: [] }))).toBeNull();
    expect(parseRemembered(null)).toBeNull();
  });
});
