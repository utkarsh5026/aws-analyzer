import { describe, expect, it } from "vitest";
import { accessOf, serviceAccess } from "./access";

describe("what the server may do", () => {
  it("is read-only until uploads are switched on, and always owns up to Invoke", () => {
    expect(accessOf(false).label).toBe("Read-only");
    expect(accessOf(true).label).toBe("Uploads on");
    expect(accessOf(false).about).toContain("Invoke");
    expect(accessOf(true).about).toContain("Invoke");
  });

  it("names the one thing a service's page does besides reading", () => {
    expect(serviceAccess("lambda_functions", false)).toContain("except Invoke");
    expect(serviceAccess("s3", true)).toContain("upload or copy");
    expect(serviceAccess("s3", false)).toBe("Everything here only reads.");
    expect(serviceAccess("dynamodb", true)).toBe("Everything here only reads.");
  });
});
