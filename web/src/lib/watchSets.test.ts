import { describe, expect, it } from "vitest";
import type { Callee, MachineCallee } from "../api/stepfunctions";
import type { WatchedKind, WatchSet } from "../api/watch";
import { lossWords, namesInWords, setNamed, watchableCallees } from "./watchSets";

const KINDS: WatchedKind[] = [
  { kind: "function", service: "lambda_functions", title: "", pages: ["lambda_functions/@function"], waits: [] },
  { kind: "queue", service: "messaging", title: "", pages: ["messaging/@queue"], waits: [] },
  { kind: "state machine", service: "stepfunctions", title: "", pages: ["stepfunctions/@machine"], waits: [] },
];

function called(kind: string, name: string, more: Partial<Callee> = {}): MachineCallee {
  const callee: Callee = {
    service: "",
    title: "",
    kind,
    action: "",
    name,
    reference: name,
    chosen_by: "",
    region: "",
    account: "",
    elsewhere: "",
    console: "",
    execution: "",
    ...more,
  };
  return { callee, actions: [], states: ["One"] };
}

describe("watchableCallees", () => {
  it("keeps what can be watched, once each", () => {
    const callees = [
      called("function", "load-orders"),
      called("function", "load-orders"),
      called("queue", "orders"),
      called("state_machine", "refunds"),
      called("table", "orders"),
      called("function", "", { chosen_by: "$.fn" }),
    ];
    expect(watchableCallees(callees, KINDS, { days: 7 })).toEqual([
      { kind: "function", name: "load-orders" },
      { kind: "queue", name: "orders" },
      { kind: "state machine", name: "refunds" },
    ]);
  });

  it("watches a function in another region by its ARN and leaves out what only the console shows", () => {
    const arn = "arn:aws:lambda:eu-west-1:123456789012:function:resize";
    const far = { region: "eu-west-1", elsewhere: "eu-west-1", console: "https://console.aws.amazon.com/" };
    const callees = [called("function", "resize", { ...far, reference: arn }), called("queue", "far", far)];
    expect(watchableCallees(callees, KINDS, { days: 7 })).toEqual([{ kind: "function", name: arn }]);
  });
});

describe("the words about sets", () => {
  it("names a few things and counts the rest", () => {
    expect(namesInWords(["etl"])).toBe("etl");
    expect(namesInWords(["etl", "orders", "api"])).toBe("etl, orders and api");
    expect(namesInWords(["a", "b", "c", "d", "e"])).toBe("a, b, c and 2 more");
  });

  it("says what opening another set would drop", () => {
    expect(lossWords([])).toBe("");
    expect(lossWords(["etl"])).toBe("etl isn't in a set, so opening this one drops it.");
    expect(lossWords(["etl", "orders"])).toBe("etl and orders aren't in a set, so opening this one drops them.");
  });

  it("finds the set a typed name would replace", () => {
    const sets: WatchSet[] = [{ name: "Night ETL", things: ["etl"], is_open: false, is_changed: false }];
    expect(setNamed(sets, " night  etl ")?.name).toBe("Night ETL");
    expect(setNamed(sets, "night")).toBeUndefined();
  });
});
