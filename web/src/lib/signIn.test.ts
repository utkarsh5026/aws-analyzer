import { describe, expect, it } from "vitest";
import type { AwsProfile } from "../api/types";
import { profileWords, standsInTheWay, UNCHECKED } from "./signIn";

const DEV: AwsProfile = { name: "dev", signs_in_with: "IAM Identity Center", region: "eu-west-1", needs_code: false };

describe("standsInTheWay", () => {
  it("only for a sure 'not signed in'", () => {
    expect(standsInTheWay(UNCHECKED)).toBe(false);
    expect(standsInTheWay({ ...UNCHECKED, state: "ok" })).toBe(false);
    for (const state of ["missing", "expired", "refused"] as const) {
      expect(standsInTheWay({ ...UNCHECKED, state })).toBe(true);
    }
  });
});

describe("profileWords", () => {
  it("says how it signs in, where it reads and what it will ask for", () => {
    expect(profileWords(DEV)).toBe("IAM Identity Center · eu-west-1");
    expect(profileWords({ ...DEV, region: "", needs_code: true })).toBe(
      "IAM Identity Center · asks for an MFA code in the terminal",
    );
  });
});
