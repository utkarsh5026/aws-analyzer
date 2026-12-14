import { describe, expect, it } from "vitest";
import type { ListedCall, RouteCard } from "../api/apiTabs";
import {
  ALL_CALLS,
  apiTabAddress,
  callBins,
  commonValues,
  filterCalls,
  lambdaRunRoute,
  lastPart,
  logBounds,
  logShare,
  logTicks,
  routeTree,
  statusCounts,
  statusFamily,
  tabWindow,
  timeShare,
  windowOptions,
} from "./apiTabs";

const NOW = new Date("2026-12-14T12:00:00Z");

function call(overrides: Partial<ListedCall>): ListedCall {
  return {
    time: "2026-12-14T11:00:00Z",
    request_id: "r-1",
    method: "GET",
    path: "",
    route: "GET /orders",
    status: 200,
    latency_ms: 120,
    integration_ms: 100,
    authorizer_ms: 10,
    why: "",
    lambda_request: "",
    ip: "203.0.113.1",
    user: "u-1",
    waits_ms: 29000,
    function: "orders-read",
    at_limit: false,
    ...overrides,
  };
}

function card(method: string, path: string): RouteCard {
  const line = {
    key: `${method} ${path}`,
    method,
    path,
    auth: "none",
    is_open: false,
    backend: "mock:mock",
    target: "mock",
    waits_ms: 29000,
    calls: null,
    errors_5xx: null,
    rate_5xx: null,
    p95_ms: null,
    tone: "",
    why: "",
  };
  return {
    line,
    backend_kind: "mock",
    backend_name: "mock",
    authorizer: "",
    api_key: false,
    sentence: "",
    command: "",
  };
}

describe("where a tab reads and opens", () => {
  it("reads the last day unless the address asks for another window", () => {
    expect(tabWindow({}, NOW)).toEqual({ kind: "recent", since: "24h" });
    expect(windowOptions(tabWindow({ since: "7d" }, NOW))).toEqual({ since: "7d", until: "" });
  });

  it("asks the server for the stage and window", () => {
    expect(apiTabAddress("errors", "orders-api", "prod", { since: "24h" })).toBe(
      "api/apigateway/api-tabs/errors/orders-api?stage=prod&since=24h",
    );
  });

  it("opens the run behind a call in its function's Logs tab", () => {
    expect(lambdaRunRoute("orders-etl", "8f5c")).toBe("#/lambda_functions/@function/orders-etl?tab=logs&request=8f5c");
  });
});

describe("scales", () => {
  it("puts a moment between the window's ends", () => {
    expect(timeShare("2026-12-14T06:00:00Z", "2026-12-14T00:00:00Z", "2026-12-14T12:00:00Z")).toBe(0.5);
    expect(timeShare("2026-12-15T00:00:00Z", "2026-12-14T00:00:00Z", "2026-12-14T12:00:00Z")).toBe(1);
  });

  it("spans whole powers of ten on a log scale", () => {
    expect(logBounds(2, 29000)).toEqual([1, 100000]);
    expect(logTicks(1, 1000)).toEqual([1, 10, 100, 1000]);
    expect(logShare(100, 1, 10000)).toBe(0.5);
  });
});

describe("the calls' filters", () => {
  const calls = [
    call({ status: 504, route: "POST /orders", at_limit: true, why: "Endpoint request timed out" }),
    call({ status: 401, user: "u-2" }),
    call({ status: 200 }),
  ];

  it("keeps the calls a chip, a menu or a word asks for", () => {
    expect(filterCalls(calls, { ...ALL_CALLS, status: "failed" })).toHaveLength(2);
    expect(filterCalls(calls, { ...ALL_CALLS, status: "limit" })).toHaveLength(1);
    expect(filterCalls(calls, { ...ALL_CALLS, user: "u-2" })).toHaveLength(1);
    expect(filterCalls(calls, { ...ALL_CALLS, text: "timed out" })).toHaveLength(1);
    expect(filterCalls(calls, { ...ALL_CALLS, text: "401" })).toHaveLength(1);
  });

  it("counts what each chip keeps and lists the routes the most called first", () => {
    expect(statusCounts(calls)).toMatchObject({ all: 3, failed: 2, "5xx": 1, "4xx": 1, "2xx": 1, limit: 1 });
    expect(commonValues(calls, "route")[0]).toEqual({ value: "GET /orders", count: 2 });
    expect(statusFamily(null)).toBe("");
  });

  it("splits each bar by how its calls ended", () => {
    const bins = callBins(calls, "2026-12-14T10:00:00Z", "2026-12-14T12:00:00Z", 2);
    expect(bins[1]).toMatchObject({ answered: 1, refused: 1, failed: 1 });
  });
});

describe("the routes' tree", () => {
  it("draws a folder only for a path that only leads on", () => {
    const lines = routeTree([card("POST", "/orders"), card("GET", "/orders"), card("GET", "/users/{id}/orders")]);
    const shape = lines.map((line) =>
      line.kind === "folder" ? `${line.depth}:${line.path}/` : `${line.depth}:${line.card.line.key}`,
    );
    expect(shape).toEqual([
      "0:GET /orders",
      "0:POST /orders",
      "0:/users/",
      "1:/users/{id}/",
      "2:GET /users/{id}/orders",
    ]);
    expect(lastPart("/orders/{id}")).toBe("/{id}");
  });
});
