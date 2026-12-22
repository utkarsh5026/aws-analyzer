import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { md5 } from "./md5";

test("the same hash as everyone else's, around the ends of a block", () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 1000, 100_003]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + length) & 255);
    expect(md5(bytes)).toBe(createHash("md5").update(bytes).digest("hex"));
  }
});
