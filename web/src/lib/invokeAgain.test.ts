import { describe, expect, it } from "vitest";
import type { InvokePage, InvokeSetup } from "../api/invoke";
import type { ExecutionView, StepDetail, StepEvent } from "../api/stepfunctions";
import {
  invokeAgainPage,
  isSameEvent,
  openingQualifier,
  outcomeThen,
  qualifierNote,
  readThenNow,
  stepEventAddress,
} from "./invokeAgain";
import { parseRoute } from "./route";

const ARN = "arn:aws:states:us-east-1:123456789012:execution:orders:run-1";
const EXPRESS_ARN = "arn:aws:states:us-east-1:123456789012:express:orders:run-1:abc";

function view(arn = ARN): ExecutionView {
  return { machine: "orders", execution: { name: "run-1", arn, start: "2026-12-28T09:00:00Z" } } as ExecutionView;
}

function step(again: Partial<StepDetail["again"]> | null = {}): StepDetail {
  const usual = { target: "orders-etl", qualifier: "", problem: "", note: "" };
  return { index: 4, name: "Load", function: "orders-etl", again: again && { ...usual, ...again } } as StepDetail;
}

function sent(change: Partial<StepEvent> = {}): StepEvent {
  return {
    machine: "orders",
    execution: "run-1",
    execution_arn: ARN,
    execution_start: null,
    step: 4,
    state: "Load",
    function: "orders-etl",
    qualifier: "",
    event: '{"id": 1}',
    note: "",
    outcome: "failed",
    tries: 1,
    error: "KeyError",
    seconds: 1.8,
    execution_failed: true,
    was_caught: false,
    redrive: "aws stepfunctions redrive-execution",
    ...change,
  };
}

const worked = { ok: true, answer: null, function_error: "" } as InvokePage;
const failed = { ok: false, answer: { errorType: "KeyError" }, function_error: "Unhandled" } as unknown as InvokePage;

function setup(...names: string[]): InvokeSetup {
  return { qualifiers: names.map((name) => ({ name, kind: "alias", version: "" })) } as unknown as InvokeSetup;
}

describe("the way to the Invoke tab", () => {
  it("names the step, never its event", () => {
    const args = parseRoute(invokeAgainPage(view(), step())).args;
    expect(args).toEqual({ tab: "invoke", machine: "orders", execution: "run-1", step: "4", state: "Load" });
    expect(stepEventAddress(args)).toBe("api/stepfunctions/step-event?machine=orders&ref=run-1&step=4&state=Load");
  });

  it("finds an Express execution by its ARN and when it started", () => {
    const args = parseRoute(invokeAgainPage(view(EXPRESS_ARN), step())).args;
    expect(args.execution).toBe(EXPRESS_ARN);
    expect(args.started).toBe("2026-12-28T09:00:00Z");
  });

  it("isn't offered for a step that called no function, or one that can't be run", () => {
    expect(invokeAgainPage(view(), step(null))).toBe("");
    expect(invokeAgainPage(view(), step({ problem: "It's in another AWS account" }))).toBe("");
  });

  it("reads nothing for a tab opened without a step", () => {
    expect(stepEventAddress({ tab: "invoke" })).toBeNull();
  });
});

describe("what it runs", () => {
  it("is the alias the step called, else the first with a word on why", () => {
    const from = sent({ qualifier: "live" });
    expect(openingQualifier(setup("$LATEST", "live"), from)).toBe("live");
    expect(qualifierNote(setup("$LATEST", "live"), from)).toBe("");
    expect(openingQualifier(setup("$LATEST"), from)).toBe("$LATEST");
    expect(qualifierNote(setup("$LATEST"), from)).toContain("The step called live");
    expect(openingQualifier(setup("$LATEST"), null)).toBe("$LATEST");
  });

  it("counts an event as edited by what it holds, not how it's indented", () => {
    expect(isSameEvent('{"id": 1}', '{\n  "id": 1\n}')).toBe(true);
    expect(isSameEvent('{"id": 1}', '{"id": 2}')).toBe(false);
    expect(isSameEvent('{"id": 1}', "{id")).toBe(false);
  });
});

describe("then and now", () => {
  it("offers the redrive when the same event works and the execution stopped at the step", () => {
    const said = readThenNow(sent(), worked, false);
    expect(said.headline).toBe("The same event works now");
    expect(said.redrive).toContain("redrive-execution");
    expect(said.startAgain).toBe("");
  });

  it("offers a new start when a Catch took the error, or it can't be redriven", () => {
    const caught = readThenNow(sent({ was_caught: true, redrive: "" }), worked, false);
    expect(caught.detail).toContain("wouldn't come back to Load");
    expect(caught.startAgain).toContain("tab=start");
    expect(readThenNow(sent({ redrive: "" }), worked, false).detail).toContain("can't be redriven");
  });

  it("never offers a redrive when only the edited event works", () => {
    const said = readThenNow(sent(), worked, true);
    expect(said.redrive).toBe("");
    expect(said.detail).toContain("fix what makes it");
  });

  it("offers nothing to carry on when the execution succeeded anyway", () => {
    const said = readThenNow(sent({ execution_failed: false, was_caught: true, redrive: "" }), worked, false);
    expect([said.detail, said.redrive, said.startAgain]).toEqual(["", "", ""]);
  });

  it("says it's the same error only when it is", () => {
    expect(readThenNow(sent(), failed, false).headline).toBe("It fails again, with the same error");
    expect(readThenNow(sent({ error: "Timeout" }), failed, false).headline).toContain("another error");
    expect(readThenNow(sent({ outcome: "ok" }), failed, false).headline).toBe("It fails now");
    expect(readThenNow(sent({ outcome: "ok" }), failed, true).headline).toBe("It fails with your edits");
  });

  it("doesn't say a function worked when the step didn't wait for it", () => {
    expect(outcomeThen(sent({ outcome: "sent" }))).toMatchObject({ tone: "", took: "" });
    expect(readThenNow(sent({ outcome: "sent" }), worked, false).headline).toBe("It works with this event");
  });
});
