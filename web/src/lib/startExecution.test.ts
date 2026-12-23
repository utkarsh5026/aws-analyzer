import { describe, expect, it } from "vitest";
import type { StartedExecution, StartSetup } from "../api/stepfunctions";
import {
  followAddress,
  inputInUse,
  nameProblem,
  openingInput,
  startedVerdict,
  startPage,
  startSetupAddress,
} from "./startExecution";

const STANDARD = "arn:aws:states:us-east-1:123456789012:execution:orders:ord-1";
const EXPRESS = "arn:aws:states:us-east-1:123456789012:express:resize:r-1:5f0c";

function setup(changes: Partial<StartSetup> = {}): StartSetup {
  return {
    machine: "orders",
    arn: "arn:aws:states:us-east-1:123456789012:stateMachine:orders",
    type: "STANDARD",
    region: "us-east-1",
    keeps_history: true,
    inputs: [{ label: "Last one that failed: ord-0", kind: "failed", input: '{"a":1}', execution: "ord-0" }],
    max_input_bytes: 262_144,
    max_name_chars: 80,
    notes: [],
    ...changes,
  };
}

function started(changes: Partial<StartedExecution> = {}): StartedExecution {
  return { arn: STANDARD, name: "ord-1", start: "2026-12-23T10:00:00Z", was_running: false, ...changes };
}

describe("startPage", () => {
  it("names a Standard execution, and an Express one by its ARN and when it started", () => {
    expect(startPage("orders")).toBe("#/stepfunctions/@machine/orders?tab=start");
    expect(startPage("orders", { name: "ord-1", arn: STANDARD })).toContain("execution=ord-1");
    const express = startPage("resize", { name: "r-1", arn: EXPRESS, start: "2026-12-23T10:00:00Z" });
    expect(decodeURIComponent(express)).toContain(`execution=${EXPRESS}`);
    expect(decodeURIComponent(express)).toContain("started=2026-12-23T10:00:00Z");
  });
});

describe("what the tab reads", () => {
  it("asks for the execution to start again, when there's one", () => {
    expect(startSetupAddress("orders", {})).toBe("api/stepfunctions/start/orders");
    expect(startSetupAddress("orders", { execution: "ord-1" })).toBe("api/stepfunctions/start/orders?execution=ord-1");
    expect(followAddress("orders", started())).toContain("refresh=true");
  });
});

describe("openingInput", () => {
  it("never fills in another execution's input than the one asked for", () => {
    expect(openingInput(setup())).toBe("{}");
    const asked = { label: "From ord-1", kind: "asked", input: '{"b":2}', execution: "ord-1" };
    expect(openingInput(setup({ inputs: [asked, ...setup().inputs] }))).toBe('{"b":2}');
  });
});

describe("inputInUse", () => {
  it("marks one of several inputs that are the same, the one picked", () => {
    const failed = { label: "Last one that failed", kind: "failed", input: '{"b":2}', execution: "ord-1" };
    const both = setup({ inputs: [{ ...failed, label: "From ord-1", kind: "asked" }, failed] });
    expect(inputInUse(both, '{"b":2}', "")?.label).toBe("From ord-1");
    expect(inputInUse(both, '{"b":2}', "Last one that failed")?.label).toBe("Last one that failed");
    expect(inputInUse(both, '{"b":3}', "From ord-1")).toBeUndefined();
  });
});

describe("nameProblem", () => {
  it("says what a name can't hold", () => {
    expect(nameProblem("", 80)).toBe("");
    expect(nameProblem("ord-7f3a.again_2", 80)).toBe("");
    expect(nameProblem("ord 7", 80)).toContain("spaces");
    expect(nameProblem("ord/7", 80)).toContain("/");
    expect(nameProblem("x".repeat(81), 80)).toContain("80");
  });
});

describe("startedVerdict", () => {
  it("says when nothing new started, and when it can't be followed", () => {
    expect(startedVerdict(started(), setup()).headline).toBe("Started ord-1");
    expect(startedVerdict(started({ was_running: true }), setup()).tone).toBe("warn");
    expect(startedVerdict(started(), setup({ keeps_history: false })).detail).toContain("logging off");
  });
});
