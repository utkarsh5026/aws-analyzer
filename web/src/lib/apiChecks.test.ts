import { describe, expect, it } from "vitest";
import type { ChangeEvent, CheckedRoute, GateStep, TestRoute } from "../api/apiChecks";
import {
  calledWords,
  cellArg,
  changeDays,
  checksAddress,
  daysBack,
  draftUrl,
  EMPTY_DRAFT,
  errorJump,
  jsonBody,
  missingWords,
  moodAtGate,
  openedCell,
  openedRoute,
  stopIndex,
  tellingGate,
  tokenWords,
} from "./apiChecks";
import { windowFromArgs } from "./timeWindow";

const NOW = Date.UTC(2026, 11, 26, 12);
const KEYS = ["address", "firewall", "signin", "limits", "backend", "answer"];

function steps(states: string[], stopped: number[] = []): GateStep[] {
  return KEYS.map((key, index) => ({
    key,
    name: key,
    state: states[index] ?? "ok",
    words: "",
    about: "",
    stopped: stopped[index] ?? 0,
  }));
}

function testRoute(key: string, overrides: Partial<TestRoute> = {}): TestRoute {
  const [method = "", path = ""] = key.split(" ");
  return {
    key,
    method,
    path,
    params: [],
    guard: "",
    needs_token: false,
    needs_key: false,
    is_signed: false,
    token_place: "",
    function: "",
    sends: method === "GET",
    cant: "",
    url: `https://a1.execute-api.us-east-1.amazonaws.com/prod${path}`,
    command: "",
    usual_ms: null,
    gates: [],
    verdict: { headline: "", detail: "", tone: "" },
    answers: [],
    ...overrides,
  };
}

function token(claims: object): string {
  const coded = btoa(JSON.stringify(claims)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `eyJhbGciOiJub25lIn0.${coded}.sig`;
}

describe("where a tab is read from", () => {
  it("names the API and leaves empty options out", () => {
    expect(checksAddress("why", "orders api", { stage: "prod", kind: "" })).toBe(
      "api/apigateway/api-checks/why/orders%20api?stage=prod",
    );
    expect(checksAddress("test", "orders-api")).toBe("api/apigateway/api-checks/test/orders-api");
  });
});

describe("the gates", () => {
  it("says where a call stopped: the first that turned it away, else its answer", () => {
    expect(stopIndex(steps(["ok", "ok", "bad", "skip", "skip", "skip"]))).toBe(2);
    expect(stopIndex(steps(["ok", "ok", "warn", "skip", "skip", "skip"]))).toBe(2);
    expect(stopIndex(steps(["ok", "ok", "ok", "ok", "bad", "ok"]))).toBe(4);
    expect(stopIndex(steps(["ok", "warn"]))).toBe(5);
  });

  it("explains the gate most calls stop at first, else the one in question", () => {
    expect(tellingGate(steps([], [0, 0, 14, 6, 37]))).toBe("backend");
    expect(tellingGate(steps(["ok", "ok", "warn", "ok", "bad"]))).toBe("backend");
    expect(tellingGate(steps([]))).toBe("address");
  });

  it("has Nim feel how it went there", () => {
    expect(["ok", "bad", "warn", "unknown"].map(moodAtGate)).toEqual(["cheering", "flopped", "worried", "worried"]);
  });
});

describe("a pasted token", () => {
  it("says when it expired or how long it has", () => {
    expect(tokenWords(token({ exp: NOW / 1000 - 7200 }), NOW)).toEqual({
      words: "This token expired 2 h ago. Get a fresh one.",
      tone: "warn",
    });
    expect(tokenWords(`Bearer ${token({ exp: NOW / 1000 + 1500 })}`, NOW).words).toContain("another 25 min");
  });

  it("owns up to what it can't read", () => {
    expect(tokenWords("", NOW).words).toBe("");
    expect(tokenWords("abc123", NOW).words).toContain("isn't a JWT");
    expect(tokenWords(token({ sub: "u" }), NOW).words).toContain("no expiry");
  });
});

describe("a test call", () => {
  const items = testRoute("GET /orders/{id}/items", { params: ["id"] });

  it("asks for what's missing before it can be sent", () => {
    expect(missingWords(items, EMPTY_DRAFT)).toBe("Fill in {id} first.");
    expect(missingWords(items, { ...EMPTY_DRAFT, params: { id: "A-1" } })).toBe("");
  });

  it("shows the address it calls as it's typed", () => {
    const draft = { ...EMPTY_DRAFT, params: { id: "A 1/$&" }, query: "?limit=10" };
    expect(draftUrl(items, draft)).toMatch(/\/orders\/A%201%2F%24%26\/items\?limit=10$/);
    const files = testRoute("GET /files/{proxy+}", { params: ["proxy"] });
    expect(draftUrl(files, { ...EMPTY_DRAFT, params: { proxy: "a/b.txt" } })).toMatch(/\/files\/a\/b\.txt$/);
  });

  it("opens on the route asked for, else one that can go at once", () => {
    const routes = [testRoute("POST /orders"), items, testRoute("GET /health")];
    expect(openedRoute(routes, "POST /orders")?.key).toBe("POST /orders");
    expect(openedRoute(routes, "")?.key).toBe("GET /health");
    expect(openedRoute([], "")).toBeNull();
  });
});

describe("the check-up's cell", () => {
  const check = (column: string, state: string) => ({ column, state, words: "", about: "", command: "" });
  const checked = (route: string, states: string[]): CheckedRoute => ({
    route,
    method: "",
    path: "",
    state: "",
    function: "",
    checks: [check("stage", states[0] ?? ""), check("who", states[1] ?? "")],
  });
  const routes = [checked("GET /a", ["ok", "warn"]), checked("GET /b", ["bad", "ok"])];

  it("is the one asked for, else the worst", () => {
    expect(openedCell(routes, cellArg("GET /a", "who"))).toEqual({ route: "GET /a", column: "who" });
    expect(openedCell(routes, "GET /gone|who")).toEqual({ route: "GET /b", column: "stage" });
    expect(openedCell([], "")).toBeNull();
  });
});

describe("the safe calls", () => {
  const answered = (state: string) => ({ column: "called", state, words: "", about: "", command: "" });

  it("say which route didn't answer as it should", () => {
    expect(calledWords(new Map())).toBe("");
    expect(calledWords(new Map([["GET /health", answered("ok")]]))).toContain("1 route, and every answer");
    const two = new Map([
      ["GET /health", answered("ok")],
      ["GET /items", answered("bad")],
    ]);
    expect(calledWords(two)).toBe("I just called 2 routes: GET /items didn't answer as it should.");
  });
});

describe("what changed", () => {
  const day = (date: string, errors: number) => ({ day: `${date}T00:00:00+00:00`, calls: 100, errors });
  const daily = [day("2026-12-21", 1), day("2026-12-22", 1), day("2026-12-23", 4)];
  const event = (when: string, name: string): ChangeEvent => ({
    when,
    kind: name ? "function" : "deployed",
    title: "",
    detail: "",
    function: name,
    is_suspect: Boolean(name),
  });

  it("flags each change on its day", () => {
    const events = [event("2026-12-21T09:12:00Z", ""), event("2026-12-22T16:20:00Z", "orders-etl")];
    expect(changeDays(daily, events).map((each) => each.deploys)).toEqual([["deployed"], ["orders-etl changed"], []]);
  });

  it("looks back whole days from where a picked window starts", () => {
    const now = new Date(NOW);
    const back = (since: string) => daysBack(windowFromArgs({ since }, now, "7d", { allowDays: false }), now);
    expect(["24h", "14d", "3h", "90d"].map(back)).toEqual([1, 14, 1, 30]);
  });

  it("shades from the day errors began, with the rates on both sides", () => {
    expect(errorJump(daily, "2026-12-23T00:00:00+00:00")).toMatchObject({ rate_before: 0.01, rate_after: 0.04 });
    expect(errorJump(daily, null)).toBeNull();
  });
});

describe("an answer's body", () => {
  it("is a tree when it's an object or a list", () => {
    expect(jsonBody('{"a":1}')).toEqual({ a: 1 });
    expect(jsonBody("3")).toBeNull();
    expect(jsonBody("<html>")).toBeNull();
  });
});
