import { describe, expect, it } from "vitest";
import { cameSince, leftOutWords, resumeAddress, waitingWords } from "./following";

describe("going on where a stream stopped", () => {
  it("asks for the lines from just before its last read", () => {
    const address = resumeAddress("api/live/x/lines?name=etl", "2026-12-24T10:10:00Z");
    expect(new URLSearchParams(address.split("?")[1]).get("since")).toBe("2026-12-24T10:08:00.000Z");
    expect(address).toContain("name=etl&");
    expect(resumeAddress("api/live/x/lines", "2026-12-24T10:10:00Z", 60)).toBe(
      "api/live/x/lines?since=2026-12-24T10%3A07%3A00.000Z",
    );
  });

  it("starts as usual before it has read", () => {
    expect(resumeAddress("api/live/x/lines?name=etl", "")).toBe("api/live/x/lines?name=etl");
  });
});

describe("a paused list", () => {
  it("counts what came since, not what it holds", () => {
    expect(cameSince(["a", "b"], ["c", "a", "b"], (each) => each)).toEqual(["c"]);
  });

  it("says what's waiting", () => {
    expect(waitingWords(0, 0, "line")).toBe("Go on");
    expect(waitingWords(1, 0, "line")).toBe("Show 1 new line");
    expect(waitingWords(1200, 2, "run")).toBe("Show 1,200 new runs, 2 with errors");
  });
});

describe("what a stream left out", () => {
  it("is said, or nothing when it sent everything", () => {
    expect(leftOutWords(0, false, "run")).toBe("");
    expect(leftOutWords(240, false, "run")).toBe("240 more runs came than fit here.");
    expect(leftOutWords(0, true, "line")).toContain("some are missing");
  });
});
