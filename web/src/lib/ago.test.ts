import { describe, expect, it } from "vitest";
import { changedAgo, readAgo } from "./ago";

describe("how long ago", () => {
  const now = Date.parse("2026-11-28T10:00:00Z");

  it("says just now under a minute, and for a time it can't read", () => {
    expect(readAgo("2026-11-28T09:59:30Z", now)).toBe("just now");
    expect(readAgo("not a time", now)).toBe("just now");
  });

  it("counts minutes, then hours", () => {
    expect(readAgo("2026-11-28T09:56:00Z", now)).toBe("4 min ago");
    expect(readAgo("2026-11-28T08:00:00Z", now)).toBe("2 h ago");
  });
});

describe("when a file changed", () => {
  const now = Date.parse("2026-11-28T10:00:00Z");

  it("says just now only under a minute", () => {
    expect(changedAgo("2026-11-28T09:59:30Z", now)).toBe("just now");
    expect(changedAgo("2026-11-28T10:00:00Z", now)).toBe("just now");
  });

  it("counts minutes under an hour, in whole minutes", () => {
    expect(changedAgo("2026-11-28T09:59:00Z", now)).toBe("1 min ago");
    expect(changedAgo("2026-11-28T09:30:00Z", now)).toBe("30 min ago");
    expect(changedAgo("2026-11-28T09:00:01Z", now)).toBe("59 min ago");
    expect(changedAgo("2026-11-28T09:00:00Z", now)).toBe("1 h ago");
  });

  it("counts hours, days, months and years", () => {
    expect(changedAgo("2026-11-28T05:00:00Z", now)).toBe("5 h ago");
    expect(changedAgo("2026-11-25T10:00:00Z", now)).toBe("3 d ago");
    expect(changedAgo("2026-07-28T10:00:00Z", now)).toBe("4 mo ago");
    expect(changedAgo("2024-11-01T10:00:00Z", now)).toBe("2 y ago");
  });

  it("says nothing without a time", () => {
    expect(changedAgo(null, now)).toBe("");
    expect(changedAgo("soon", now)).toBe("");
  });
});
