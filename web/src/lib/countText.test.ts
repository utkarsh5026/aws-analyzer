import { describe, expect, it } from "vitest";
import { readCount, writeCount } from "./countText";

describe("readCount", () => {
  it.each(["1,204", "$12.40", "98.5%", "3.2 GB", "~$1,020.55/month", "7", "350 ms", "0.03%"])(
    "takes %s apart and writes it back the same",
    (text) => {
      const count = readCount(text);
      expect(count && writeCount(count, count.value)).toBe(text);
    },
  );

  it.each(["2026-12-22", "python3.12", "2 of 5", "none", "0", "3d ago", "us-east-1", "1d 4h", ""])(
    "leaves %s alone",
    (text) => {
      expect(readCount(text)).toBeNull();
    },
  );

  it("keeps the shape on the way up", () => {
    const count = readCount("$1,204.50/month");
    expect(count && writeCount(count, 602.25)).toBe("$602.25/month");
  });
});
