import { describe, expect, it } from "vitest";
import type { StartingEvent } from "../api/invoke";
import {
  type Inputs,
  keepInputs,
  keptInputs,
  openInput,
  putBack,
  renamed,
  withCallsInput,
  withEvent,
  withInput,
  withoutInput,
} from "./invokeInputs";

const NONE: Inputs = { list: [], open: 0 };
const EVENTS: StartingEvent[] = [
  { label: "Last failed run", event: '{"key": "bad"}', kind: "failed", note: "KeyError", request_id: "a1", at: "" },
];

function store(held: Record<string, string> = {}) {
  return {
    held,
    getItem: (key: string) => held[key] ?? null,
    setItem: (key: string, value: string) => {
      held[key] = value;
    },
  };
}

function names(inputs: Inputs): string[] {
  return inputs.list.map((each) => each.name);
}

describe("the inputs", () => {
  it("get names of their own, and the new one opens", () => {
    const inputs = withInput(withInput(withInput(NONE, "Input"), "Input"), "Input");
    expect(names(inputs)).toEqual(["Input", "Input 2", "Input 3"]);
    expect(openInput(inputs).name).toBe("Input 3");
  });

  it("take the name of the event picked until the user names them", () => {
    const picked = withEvent(withInput(NONE, "Input"), '{"Records": []}', "SQS message");
    expect(names(picked)).toEqual(["SQS message"]);
    const mine = renamed(picked, picked.open, " Order 42 ");
    expect(names(withEvent(mine, "{}", "Empty"))).toEqual(["Order 42"]);
    expect(names(renamed(mine, mine.open, "  "))).toEqual(["Order 42"]);
  });

  it("open the one beside when the open one is closed, and keep the last", () => {
    const two = withInput(withInput(NONE, "A"), "B");
    const one = withoutInput(two, two.open);
    expect(openInput(one).name).toBe("A");
    expect(withoutInput(one, one.open)).toBe(one);
  });

  it("put an event back as it was, opening its input", () => {
    const inputs = withInput(withInput(NONE, "LoadOrders", '{"edited":1}'), "B");
    const first = inputs.list[0]?.id ?? 0;
    expect(openInput(putBack(inputs, first, '{"a":1}'))).toMatchObject({ name: "LoadOrders", event: '{"a":1}' });
  });

  it("bring back what a call was sent, as a new input once it was edited", () => {
    const inputs = withInput(withInput(NONE, "A", '{"a":1}'), "B", '{"b":1}');
    expect(openInput(withCallsInput(inputs, "A", '{"a":1}')).name).toBe("A");
    const back = withCallsInput(inputs, "A", '{"a":0}');
    expect(openInput(back)).toMatchObject({ name: "A 2", event: '{"a":0}' });
  });
});

describe("the inputs kept", () => {
  it("come back per function, and start from the first event offered", () => {
    const storage = store();
    expect(names(keptInputs("etl", EVENTS, storage))).toEqual(["Last failed run"]);
    const inputs = withInput(withInput(NONE, "A"), "B");
    keepInputs("etl", inputs, storage);
    expect(keptInputs("etl", EVENTS, storage)).toEqual(inputs);
    expect(names(keptInputs("other", [], storage))).toEqual(["Input"]);
  });

  it("take over the one event kept before, and survive what can't be read", () => {
    expect(openInput(keptInputs("etl", EVENTS, store({ "aa-iv:etl": '{"x":1}' })))).toMatchObject({
      name: "Last event",
      event: '{"x":1}',
    });
    expect(names(keptInputs("etl", EVENTS, store({ "aa-iv-inputs:etl": "{not json" })))).toEqual(["Last failed run"]);
    expect(names(keptInputs("etl", EVENTS, store({ "aa-iv-inputs:etl": '{"list":[3]}' })))).toEqual([
      "Last failed run",
    ]);
  });
});
