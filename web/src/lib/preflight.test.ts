import { describe, expect, it } from "vitest";
import type { PermissionCheck, Preflight } from "../api/preflight";
import { adminMessage, checkHeadline, checkMeaning, sorted } from "./preflight";

function check(action: string, decision: PermissionCheck["decision"], isEssential = true): PermissionCheck {
  return { action, decision, purpose: "", why: "", grant: "*", is_fixable: true, is_essential: isEssential };
}

function access(state: Preflight["state"], checks: PermissionCheck[]): Preflight {
  return { state, checks, who: "the role etl", account: "123456789012", problem: "", policy: "{}" };
}

describe("the check before a job", () => {
  it("counts only what stops the job as missing", () => {
    const found = access("blocked", [check("a", "denied"), check("b", "denied", false), check("c", "allowed")]);
    expect(checkHeadline(found, "Copy")).toBe("Copy not started: 1 of the 3 permissions it needs is missing");
    expect(sorted(found).open.map((each) => each.action)).toEqual(["a", "b"]);
    expect(checkMeaning(found)).toContain("nothing was sent");
  });

  it("says it's ready, or how much isn't known", () => {
    expect(checkHeadline(access("ready", [check("a", "allowed")]), "Copy")).toBe("You have the permission this needs");
    const unsure = access("unsure", [check("a", "unknown"), check("b", "allowed")]);
    expect(checkHeadline(unsure, "Copy")).toBe("1 permission of 2 may be missing");
    expect(checkHeadline(access("unsure", [check("a", "unknown")]), "Copy")).toBe("Couldn't check every permission");
  });

  it("asks the admin for the policy, for who it is", () => {
    expect(adminMessage(access("blocked", []))).toBe(
      "Hi, could you add this IAM policy to the role etl in AWS account 123456789012?\n\n{}\n",
    );
  });
});
