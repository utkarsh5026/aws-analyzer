import { describe, expect, it } from "vitest";
import type { ApiPage, Backend, RouteLine } from "../api/apigateway";
import type { Action } from "../blocks/types";
import {
  apiLabelFor,
  apiPage,
  apiPageForAction,
  apiPlaceOfCall,
  apiPlaceOfCommand,
  apiTabOf,
  apiVerdictLinks,
  backendRoute,
  countWords,
  daysOf,
  gatewayShare,
  isSlow,
  mappedBackends,
  mappedRoutes,
  msWords,
  percentWords,
  routeNumbersWords,
} from "./apiPage";

function route(method: string, path: string, backend: string, tone = ""): RouteLine {
  return {
    key: `${method} ${path}`,
    method,
    path,
    auth: "IAM",
    is_open: false,
    backend,
    target: backend,
    waits_ms: 29000,
    calls: 100,
    errors_5xx: 0,
    rate_5xx: 0,
    p95_ms: 120,
    tone,
    why: "",
  };
}

function backend(key: string, kind: string, tone = "", routes: string[] = []): Backend {
  return { key, kind, label: key.split(":")[1] ?? key, routes, timeout_s: null, tone, problem: "" };
}

function page(overrides: Partial<ApiPage> = {}): ApiPage {
  return {
    api: {
      id: "a1b2",
      name: "orders-api",
      kind: "REST",
      kind_label: "REST API",
      region: "us-east-1",
      endpoint_type: "REGIONAL",
      description: "",
      url: "",
      stage: "prod",
      stages: ["prod", "dev"],
      routes: 2,
      created: null,
    },
    days: 7,
    read_at: "2026-12-10T00:00:00Z",
    verdict: { headline: "Fine", detail: "", tone: "ok" },
    numbers: {
      unit: "calls",
      requests: 1000,
      errors_5xx: 0,
      errors_4xx: 0,
      rate_5xx: 0,
      rate_4xx: 0,
      latency_ms: 200,
      p95_ms: 400,
      integration_ms: 150,
      limit_ms: 29000,
    },
    daily: [],
    routes: [],
    routes_from: "",
    backends: [],
    causes: [],
    causes_from: "",
    findings: [],
    passing: [],
    cost: [],
    monthly: 0,
    notes: [],
    errors: {},
    ...overrides,
  };
}

function action(command: string, args: unknown[] = [], kwargs: Record<string, unknown> = {}): Action {
  return { call: `${command}(...)`, command, args, kwargs } as Action;
}

describe("the API page's address", () => {
  it("leaves out what's the default", () => {
    expect(apiPage("orders-api")).toBe("#/apigateway/@api/orders-api");
    expect(apiPage("orders-api", "errors", "dev", 14)).toContain("tab=errors");
    expect(apiPage("orders-api", "errors", "dev", 14)).toContain("stage=dev");
    expect(apiPage("orders-api", "errors", "dev", 14)).toContain("days=14");
  });

  it("reads the tab and days, falling back on the Overview and a week", () => {
    expect(apiTabOf({ tab: "routes" }).key).toBe("routes");
    expect(apiTabOf({ tab: "nonsense" }).key).toBe("overview");
    expect(daysOf({ days: "14" })).toBe(14);
    expect(daysOf({ days: "400" })).toBe(7);
  });
});

describe("where API Gateway's commands went", () => {
  it("opens each command's tab, with the stage, days and window it was given", () => {
    expect(apiPlaceOfCommand("api_info", { name: "orders-api", days: "14" })).toBe(
      "#/apigateway/@api/orders-api?days=14",
    );
    expect(apiPlaceOfCommand("errors", { name: "orders-api", stage: "dev", since: "7d", run: "1" })).toBe(
      "#/apigateway/@api/orders-api?tab=errors&stage=dev&since=7d",
    );
    expect(apiPlaceOfCommand("routes", { name: "orders-api", since: "7d" })).toBe(
      "#/apigateway/@api/orders-api?tab=routes",
    );
  });

  it("keeps the calls asked for: a chip for a kind of status, the search box for one status or some text", () => {
    const calls = (args: Record<string, string>) => apiPlaceOfCommand("calls", { name: "orders-api", ...args });
    expect(calls({ status: "5xx" })).toBe("#/apigateway/@api/orders-api?tab=calls&status=5xx");
    expect(calls({ status: "504" })).toBe("#/apigateway/@api/orders-api?tab=calls&q=504");
    expect(calls({ search: "c0ffee" })).toBe("#/apigateway/@api/orders-api?tab=calls&q=c0ffee");
  });

  it("opens the list when no API is named, and leaves other calls alone", () => {
    expect(apiPlaceOfCommand("errors", {})).toBe("#/apigateway/apis");
    expect(apiPlaceOfCall(action("apis"))).toBe("#/apigateway/apis");
    expect(apiPlaceOfCall(action("errors", ["search-api"]))).toBe("#/apigateway/@api/search-api?tab=errors");
    expect(apiPlaceOfCall(action("help"))).toBeNull();
    expect(apiPlaceOfCall({ call: "aws apigateway get-rest-apis", cli: true })).toBeNull();
  });
});

describe("where a finding's call goes", () => {
  const names = ["orders-api", "a1b2"];

  it("opens the tab of the command, about this API", () => {
    expect(apiPageForAction(names, action("errors", ["orders-api"]))).toBe(apiPage("orders-api", "errors"));
    expect(apiPageForAction(names, action("performance", ["a1b2"], { stage: "dev" }))).toBe(
      apiPage("orders-api", "performance", "dev"),
    );
  });

  it("leaves calls about another API, and commands with no tab, to their own place", () => {
    expect(apiPageForAction(names, action("errors", ["search-api"]))).toBeNull();
    expect(apiPageForAction(names, action("apis"))).toBeNull();
    expect(apiLabelFor(action("routes"))).toBe("Open Routes");
  });
});

describe("the verdict's buttons", () => {
  it("leads with why calls fail when it's failing", () => {
    const links = apiVerdictLinks(page({ verdict: { headline: "", detail: "", tone: "bad" } }));
    expect(links[0]?.label).toBe("See why calls fail");
    expect(links[0]?.href).toContain("tab=errors");
  });

  it("leads with where the time goes when it's slow", () => {
    const slow = page();
    if (slow.numbers) slow.numbers.p95_ms = 28000;
    expect(isSlow(slow)).toBe(true);
    expect(apiVerdictLinks(slow)[0]?.label).toBe("Where the time goes");
  });

  it("points at its stages when it has no calls", () => {
    expect(apiVerdictLinks(page({ numbers: null }))[0]?.label).toBe("Stages");
  });
});

describe("the map", () => {
  it("puts backends in trouble first and groups routes by them", () => {
    const routes = [route("GET", "/b", "lambda:read"), route("POST", "/a", "lambda:etl", "bad")];
    const backends = [backend("lambda:read", "Lambda", "", ["x", "y"]), backend("lambda:etl", "Lambda", "bad")];
    const shown = page({ routes, backends });
    expect(mappedBackends(shown).map((each) => each.key)).toEqual(["lambda:etl", "lambda:read"]);
    expect(mappedRoutes(shown).map((each) => each.key)).toEqual(["POST /a", "GET /b"]);
  });

  it("opens a Lambda backend's page, and nothing for the others", () => {
    expect(backendRoute(backend("lambda:orders-etl", "Lambda"))).toBe("#/lambda_functions/@function/orders-etl");
    expect(backendRoute(backend("http:example.com", "HTTP"))).toBeNull();
  });
});

describe("numbers in words", () => {
  it("says shares, times and counts the way a person would", () => {
    expect(percentWords(0.029)).toBe("2.9%");
    expect(percentWords(0.0003)).toBe("0.03%");
    expect(percentWords(0)).toBe("0%");
    expect(msWords(240)).toBe("240 ms");
    expect(msWords(2400)).toBe("2.4 s");
    expect(msWords(29000)).toBe("29 s");
    expect(msWords(null)).toBe("—");
    expect(countWords(2_104_550)).toBe("2.1M");
    expect(countWords(612_400)).toBe("612K");
    expect(countWords(940)).toBe("940");
  });

  it("sums up a route's numbers, and says nothing when none were read", () => {
    const busy = { ...route("POST", "/orders", "x"), calls: 612_400, rate_5xx: 0.096, p95_ms: 29000 };
    expect(routeNumbersWords(busy)).toBe("612K calls · 9.6% 5xx · p95 29 s");
    expect(routeNumbersWords({ ...busy, calls: null })).toBe("");
  });

  it("splits a call's time between the backend and API Gateway", () => {
    expect(gatewayShare(page())).toBeCloseTo(0.25);
    expect(gatewayShare(page({ numbers: null }))).toBeNull();
  });
});
