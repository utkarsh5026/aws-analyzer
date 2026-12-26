import { describe, expect, it } from "vitest";
import { accessOf, serviceAccess } from "./access";

describe("what the server may do", () => {
  it("is read-only until uploads are switched on, and always owns up to what a button runs", () => {
    expect(accessOf(false).label).toBe("Read-only");
    expect(accessOf(true).label).toBe("Uploads on");
    expect(accessOf(false).about).toContain("Invoke");
    expect(accessOf(true).about).toContain("Invoke");
    expect(accessOf(false).about).toContain("Start execution");
    expect(accessOf(true).about).toContain("Start execution");
  });

  it("says a demo's account is made up, before anything else", () => {
    expect(accessOf(true, true).label).toBe("Demo data");
    expect(accessOf(true, true).about).toContain("Nothing reaches AWS");
  });

  it("names the one thing a service's page does besides reading", () => {
    expect(serviceAccess("stepfunctions", false)).toContain("except Start execution");
    expect(serviceAccess("apigateway", false)).toContain("GET, HEAD or OPTIONS only");
    expect(serviceAccess("s3", true)).toContain("upload or copy");
    expect(serviceAccess("s3", false)).toBe("Everything here only reads.");
    expect(serviceAccess("dynamodb", true)).toBe("Everything here only reads.");
  });
});
