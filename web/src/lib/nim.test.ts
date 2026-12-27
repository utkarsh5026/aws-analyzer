import { describe, expect, it } from "vitest";
import type { Attention } from "../api/types";
import {
  firstWait,
  gazeTowards,
  idleWait,
  MOODS,
  mascotShownFrom,
  moodOfCheck,
  moodOfError,
  moodOfTone,
  pickGesture,
} from "./nim";

function checked(levels: string[], note = ""): Attention {
  return { concerns: levels.map((level) => ({ level })), note } as unknown as Attention;
}

function mood(attention: Attention | undefined, rest: { checking?: boolean; error?: string } = {}) {
  return moodOfCheck({ attention, checking: false, error: "", ...rest });
}

describe("moodOfError", () => {
  it("knows a server that's gone", () => {
    expect(moodOfError("Couldn't read orders-etl: Failed to fetch")).toBe("offline");
  });

  it("knows when AWS said no", () => {
    expect(moodOfError("AccessDeniedException: User is not authorized to perform lambda:GetFunction")).toBe("locked");
    expect(moodOfError("ExpiredToken: The security token included in the request is expired")).toBe("locked");
  });

  it("knows a request that should wait", () => {
    expect(moodOfError("ThrottlingException: Rate exceeded")).toBe("waiting");
  });

  it("knows a thing that isn't there", () => {
    expect(moodOfError("ResourceNotFoundException: Function not found")).toBe("puzzled");
    expect(moodOfError("There's no function called ordrs")).toBe("puzzled");
  });

  it("storms at anything else", () => {
    expect(moodOfError("The server answered 500.")).toBe("flopped");
  });
});

describe("gazeTowards", () => {
  it("looks at the pointer, never further than the eyes go", () => {
    expect(gazeTowards(0, 0)).toEqual({ x: 0, y: 0 });
    expect(gazeTowards(5000, 0)).toEqual({ x: 3.5, y: 0 });
    expect(gazeTowards(0, -130)).toEqual({ x: 0, y: -1.75 });
  });
});

describe("moodOfTone", () => {
  it("is the verdict's weather, calm for a tone that says nothing", () => {
    expect(["bad", "warn", "ok", ""].map(moodOfTone)).toEqual(["flopped", "worried", "napping", ""]);
  });
});

describe("moodOfCheck", () => {
  it("is calm until the service is checked", () => {
    expect(mood(undefined)).toBe("");
    expect(mood(checked(["bad"]), { checking: true })).toBe("");
  });

  it("has the weather of the worst thing found", () => {
    expect(mood(checked(["info", "bad", "warn"]))).toBe("flopped");
    expect(mood(checked(["info", "warn"]))).toBe("worried");
  });

  it("goes about its business over notes alone", () => {
    expect(mood(checked(["info"]))).toBe("");
  });

  it("naps when nothing needs doing", () => {
    expect(mood(checked([]))).toBe("napping");
  });

  it("says why a check couldn't run", () => {
    expect(mood(checked([], "AccessDenied: s3:ListAllMyBuckets"))).toBe("locked");
    expect(mood(undefined, { error: "Failed to fetch" })).toBe("offline");
  });
});

describe("pickGesture", () => {
  it("has a calm Nim water its plant first, soon after it lands", () => {
    expect(pickGesture("", 0)).toBe("water");
    expect(firstWait("")).toBeLessThan(firstWait("worried"));
  });

  it("has one for every mood that comes to rest", () => {
    const restless = ["working", "thinking", "waiting"];
    for (const mood of MOODS) expect(Boolean(pickGesture(mood, 0.99)), mood).toBe(!restless.includes(mood));
  });

  it("never blinks with its eyes shut", () => {
    for (const chance of [0, 0.3, 0.6, 0.99]) expect(pickGesture("napping", chance)).not.toBe("blink");
  });
});

describe("idleWait", () => {
  it("rests for 4 to 9 seconds", () => {
    expect([idleWait(0), idleWait(1)]).toEqual([4_000, 9_000]);
  });
});

describe("mascotShownFrom", () => {
  it("shows Nim until someone turns it off", () => {
    expect(mascotShownFrom(null)).toBe(true);
    expect(mascotShownFrom("on")).toBe(true);
    expect(mascotShownFrom("off")).toBe(false);
  });
});
