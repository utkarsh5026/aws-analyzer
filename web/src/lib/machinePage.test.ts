import { describe, expect, it } from "vitest";
import type { FlowEdge, FlowLayout, FlowNode, MachinePage, PageExecution, StateLine } from "../api/stepfunctions";
import type { Action } from "../blocks/types";
import {
  arrowed,
  BY_EXECUTION,
  BY_FAILURES,
  clampZoom,
  colouringOf,
  DEFINITION_TAB,
  defaultColouring,
  drawnBox,
  enclosing,
  executionRoute,
  failingAsks,
  fitZoom,
  LEAST_ZOOM,
  MOST_ZOOM,
  machineLabelFor,
  machineName,
  machinePage,
  machinePageForAction,
  machineTabOf,
  machineVerdictLinks,
  marksAddress,
  neighbours,
  PLAIN,
  pickableExecutions,
  roundedPath,
  secondsWords,
  shareWords,
  statusTone,
  statusWords,
  usedMarks,
} from "./machinePage";

function node(name: string, parent = "", inner: string[] = []): FlowNode {
  return {
    name,
    type: "Task",
    does: "",
    layer: 0,
    column: 0,
    x: 0,
    y: 0,
    width: 200,
    height: 50,
    inner,
    ends: false,
    parent,
    depth: parent ? 1 : 0,
    kind: "Lambda: Invoke",
    icon: "lambda",
    dividers: [],
    branch: 0,
  };
}

function edge(source: string, target: string): FlowEdge {
  return { source, target, kind: "next", label: "", points: [], label_at: null };
}

function state(name: string, parent = "", extra: Partial<StateLine> = {}): StateLine {
  return {
    name,
    type: "Task",
    kind: "Lambda: Invoke",
    does: "",
    parent,
    depth: parent ? 1 : 0,
    function: "",
    child: "",
    next: [],
    ends: false,
    retries: [],
    catches: [],
    timeout: null,
    heartbeat: null,
    comment: "",
    max_concurrency: null,
    distributed: false,
    limits: [],
    tone: "",
    why: "",
    source: "{}",
    first_line: 0,
    last_line: 0,
    calls: [],
    ...extra,
  };
}

function execution(name: string, status: string): PageExecution {
  return {
    name,
    arn: `arn:${name}`,
    status,
    start: null,
    stop: null,
    seconds: null,
    error: "",
    cause: "",
    redrives: 0,
  };
}

const LAYOUT: FlowLayout = {
  nodes: [node("Load"), node("ProcessItems", "", ["Resize"]), node("Notify")],
  edges: [edge("Load", "ProcessItems"), edge("ProcessItems", "Notify")],
  start: "Load",
  width: 400,
  height: 800,
  pills: [],
};

function page(unsuccessful: number, started: number, keepsHistory = true): MachinePage {
  return {
    machine: {
      name: "orders",
      arn: "arn:aws:states:us-east-1:111122223333:stateMachine:orders",
      type: "STANDARD",
      status: "ACTIVE",
      region: "us-east-1",
      created: null,
      description: "",
      role: "",
      log_level: "OFF",
      tracing: false,
      start_at: "Load",
      states: 4,
      functions: [],
      children: [],
      keeps_history: keepsHistory,
    },
    days: 7,
    read_at: "2026-12-11T00:00:00Z",
    verdict: { headline: "", detail: "", tone: unsuccessful ? "bad" : "ok" },
    numbers: {
      started,
      succeeded: started - unsuccessful,
      failed: unsuccessful,
      timed_out: 0,
      aborted: 0,
      throttled: 0,
      unsuccessful,
      failure_rate: started ? unsuccessful / started : 0,
      average_ms: null,
    },
    daily: [],
    graph: LAYOUT,
    states: [state("Load"), state("ProcessItems"), state("Resize", "ProcessItems"), state("Notify")],
    recent: [],
    recent_from: "history",
    recent_note: "",
    findings: [],
    passing: [],
    monthly: null,
    transitions: 0,
    cost_note: "",
    callees: [],
    definition: "{}",
    answers: [],
    mermaid: "",
    notes: [],
    errors: {},
  };
}

describe("machinePage", () => {
  it("leaves the Overview and the usual days out of the address", () => {
    expect(machinePage("orders")).toBe("#/stepfunctions/@machine/orders");
    expect(machinePage("orders", "overview", { days: 7 })).toBe("#/stepfunctions/@machine/orders");
  });

  it("keeps the tab, the days and the colouring", () => {
    expect(machinePage("orders", "failures", { days: 30 })).toBe(
      "#/stepfunctions/@machine/orders?tab=failures&since=30d",
    );
    expect(machinePage("orders", "", { days: 7 }, { by: "execution", execution: "run-1" })).toBe(
      "#/stepfunctions/@machine/orders?by=execution&execution=run-1",
    );
  });
});

describe("machineTabOf", () => {
  it("finds the tab the address names, else the Overview", () => {
    expect(machineTabOf({ tab: DEFINITION_TAB }).key).toBe(DEFINITION_TAB);
    expect(machineTabOf({ tab: "nope" }).key).toBe("overview");
    expect(machineTabOf({}).command).toBe("state_machine");
  });
});

describe("colouring", () => {
  it("opens on where executions stop when some failed and history can be read", () => {
    expect(defaultColouring(page(3, 100))).toBe(BY_FAILURES);
    expect(defaultColouring(page(0, 100))).toBe(PLAIN);
    expect(defaultColouring(page(3, 100, false))).toBe(PLAIN);
  });

  it("takes by= when it names a colouring", () => {
    expect(colouringOf({ by: "timings" }, PLAIN)).toBe("timings");
    expect(colouringOf({ by: "rainbow" }, BY_FAILURES)).toBe(BY_FAILURES);
    expect(colouringOf({}, PLAIN)).toBe(PLAIN);
  });
});

describe("marksAddress", () => {
  it("reads nothing for a plain graph, or one execution not yet picked", () => {
    expect(marksAddress("orders", PLAIN, { days: 7 })).toBeNull();
    expect(marksAddress("orders", BY_EXECUTION, { days: 7 })).toBeNull();
  });

  it("names what colours it and over which days", () => {
    expect(marksAddress("orders", BY_FAILURES, { days: 30 })).toBe(
      "api/stepfunctions/machines/orders/marks?by=failures&days=30",
    );
    expect(marksAddress("my flow", BY_EXECUTION, { days: 7 }, "run 1")).toBe(
      "api/stepfunctions/machines/my%20flow/marks?by=execution&days=7&execution=run+1",
    );
  });
});

describe("machinePageForAction", () => {
  const names = ["orders", "arn:aws:states:us-east-1:111122223333:stateMachine:orders"];

  it("sends calls about this state machine to their tab", () => {
    const failures: Action = { call: "failures('orders')", command: "failures", args: ["orders"] };
    const graph: Action = { call: "graph('orders')", command: "graph", kwargs: { name: names[1] } };
    expect(machinePageForAction(names, failures, { days: 7 })).toBe("#/stepfunctions/@machine/orders?tab=failures");
    expect(machinePageForAction(names, graph, { days: 7 })).toBe("#/stepfunctions/@machine/orders");
  });

  it("leaves another state machine's calls, CLI commands and commands that are not its own", () => {
    const other: Action = { call: "failures('refunds')", command: "failures", args: ["refunds"] };
    const cli: Action = { call: "aws stepfunctions list", cli: true };
    const unknown: Action = { call: "help()", command: "help" };
    expect(machinePageForAction(names, other)).toBeNull();
    expect(machinePageForAction(names, cli)).toBeNull();
    expect(machinePageForAction(names, unknown)).toBeNull();
  });

  it("opens an execution beside another for compare()", () => {
    const pair: Action = { call: "compare('a', 'b')", command: "compare", args: ["a", "b"] };
    const alone: Action = { call: "compare('orders/a')", command: "compare", args: ["orders/a"] };
    const at = "#/stepfunctions/@machine/orders?tab=executions&execution=a&view=compare";
    expect(machinePageForAction(names, pair)).toBe(`${at}&other=b`);
    expect(machinePageForAction(names, alone)).toBe(at);
  });

  it("names the tab a link opens", () => {
    expect(machineLabelFor({ call: "", command: "executions" })).toBe("Open Executions");
    expect(machineLabelFor({ call: "", command: "compare" })).toBe("Compare them");
  });
});

describe("machineVerdictLinks", () => {
  it("leads to the failures when executions fail", () => {
    const links = machineVerdictLinks(page(3, 100));
    expect(links[0]).toEqual({
      label: "See why executions fail",
      href: "#/stepfunctions/@machine/orders?tab=failures",
      isPrimary: true,
    });
  });

  it("leads to the definition when nothing ran", () => {
    expect(machineVerdictLinks(page(0, 0)).map((link) => link.label)).toEqual(["Definition"]);
  });
});

describe("executions", () => {
  it("reads a name from an ARN and keeps a name", () => {
    expect(machineName("arn:aws:states:us-east-1:1:stateMachine:orders")).toBe("orders");
    expect(machineName("orders")).toBe("orders");
  });

  it("opens an execution's report, run", () => {
    expect(executionRoute("orders", "run-1")).toBe("#/stepfunctions/@machine/orders?tab=executions&execution=run-1");
    expect(executionRoute("orders", "run-1", { days: 30 })).toContain("since=30d");
  });

  it("puts the executions that didn't succeed first", () => {
    const recent = [execution("a", "SUCCEEDED"), execution("b", "FAILED"), execution("c", "TIMED_OUT")];
    expect(pickableExecutions(recent).map((each) => each.name)).toEqual(["b", "c", "a"]);
  });

  it("words a status and its tone", () => {
    expect(statusWords("TIMED_OUT")).toBe("timed out");
    expect(statusTone("ABORTED")).toBe("bad");
    expect(statusTone("SUCCEEDED")).toBe("ok");
    expect(statusTone("RUNNING")).toBe("run");
  });
});

describe("words", () => {
  it("words a time at its scale", () => {
    expect(secondsWords(null)).toBe("—");
    expect(secondsWords(0.24)).toBe("240 ms");
    expect(secondsWords(2.43)).toBe("2.4 s");
    expect(secondsWords(245)).toBe("4m 05s");
    expect(secondsWords(10800)).toBe("3h 00m");
  });

  it("words a share", () => {
    expect(shareWords(0)).toBe("0%");
    expect(shareWords(0.04)).toBe("4.0%");
    expect(shareWords(0.0004)).toBe("0.04%");
  });

  it("lists the marks used, in the legend's order", () => {
    expect(usedMarks({ Load: "failed", Notify: "ok", Resize: "ok" })).toEqual(["ok", "failed"]);
  });
});

describe("the graph's shapes", () => {
  it("rings the Map a state is drawn in when the state isn't drawn", () => {
    expect(drawnBox(LAYOUT, page(0, 0), "Load")).toBe("Load");
    expect(drawnBox(LAYOUT, page(0, 0), "Resize")).toBe("ProcessItems");
    expect(enclosing(page(0, 0), "Resize")).toEqual(["ProcessItems"]);
  });

  it("finds a state's neighbours and what it holds", () => {
    expect([...neighbours(LAYOUT, "ProcessItems")].sort()).toEqual(["Load", "Notify", "ProcessItems", "Resize"]);
  });

  it("rounds a corner and points the head the way the last stretch goes", () => {
    expect(roundedPath([[0, 0]])).toBe("");
    expect(
      roundedPath([
        [0, 0],
        [0, 100],
        [100, 100],
      ]),
    ).toContain("Q0.0 100.0");
    const { line, head } = arrowed([
      [0, 0],
      [0, 100],
    ]);
    expect(head.startsWith("M0.0 100.0")).toBe(true);
    expect((line.at(-1) as [number, number])[1]).toBeLessThan(100);
  });

  it("fits the graph in its frame, never past life size", () => {
    expect(fitZoom(LAYOUT, 2000, 2000)).toBe(1);
    expect(fitZoom(LAYOUT, 424, 424)).toBe(0.5);
    expect(fitZoom(LAYOUT, 0, 0)).toBe(1);
    expect(clampZoom(10)).toBe(MOST_ZOOM);
    expect(clampZoom(0)).toBe(LEAST_ZOOM);
  });
});

describe("failingAsks", () => {
  const serious = { question: "Is it serious?", headline: [{ text: "It can be." }], points: [], tone: "warn" };

  it("asks nothing of a state machine that works", () => {
    expect(failingAsks(page(0, 10))).toEqual([]);
  });

  it("offers why, read once it's asked, before how serious it is", () => {
    const [why, second] = failingAsks({ ...page(3, 10), answers: [serious] });
    expect(why).toMatchObject({ address: "api/stepfunctions/why/orders?days=7" });
    expect(second?.question).toBe("Is it serious?");
  });

  it("leaves why out when no execution leaves a record", () => {
    const asks = failingAsks({ ...page(3, 10, false), answers: [serious] });
    expect(asks.map((ask) => ask.question)).toEqual(["Is it serious?"]);
  });
});
