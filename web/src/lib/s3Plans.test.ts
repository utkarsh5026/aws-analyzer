import { describe, expect, it } from "vitest";
import { clockWords, lifetimeWords, money, restoreStateWords, scriptName, unreadWords } from "./s3Plans";

describe("money", () => {
  it("writes amounts as the reports do", () => {
    expect(money(12.345)).toBe("$12.35");
    expect(money(0.004)).toBe("<$0.01");
    expect(money(0)).toBe("$0.00");
    expect(money(12345.6)).toBe("$12,346");
  });
});

describe("lifetimeWords", () => {
  it("says a length of time the way a person would", () => {
    expect(lifetimeWords(2820)).toBe("47 minutes");
    expect(lifetimeWords(60)).toBe("1 minute");
    expect(lifetimeWords(7200)).toBe("2 hours");
    expect(lifetimeWords(5400)).toBe("1 hour 30 minutes");
    expect(lifetimeWords(604800)).toBe("7 days");
    expect(lifetimeWords(0)).toBe("no time");
  });
});

describe("clockWords", () => {
  it("names today and tomorrow, else the date", () => {
    const now = new Date(2026, 11, 1, 10, 0);
    expect(clockWords(new Date(2026, 11, 1, 14, 51).toISOString(), now)).toBe("today 14:51");
    expect(clockWords(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe("tomorrow 09:00");
    expect(clockWords(new Date(2026, 11, 8, 14, 51).toISOString(), now)).toBe("8 Dec, 14:51");
    expect(clockWords("soon", now)).toBe("soon");
  });
});

describe("restoreStateWords", () => {
  it("says where an archived file is", () => {
    const now = new Date(2026, 11, 1, 10, 0);
    expect(restoreStateWords("archived", null, now)).toBe("Archived");
    expect(restoreStateWords("restoring", null, now)).toBe("Restoring…");
    expect(restoreStateWords("restored", new Date(2026, 11, 1, 23, 0).toISOString(), now)).toBe(
      "Readable until today 23:00",
    );
  });
});

describe("scriptName", () => {
  it("keeps a file name safe to save", () => {
    expect(scriptName("restore-demo-lake-archive.sh")).toBe("restore-demo-lake-archive.sh");
    expect(scriptName("a b/c.sh")).toBe("a-b-c.sh");
    expect(scriptName("")).toBe("restore.sh");
  });
});

describe("unreadWords", () => {
  it("lists what couldn't be read, or nothing", () => {
    expect(unreadWords({ kms: "AccessDenied" })).toBe(" Couldn't read: kms (AccessDenied).");
    expect(unreadWords({})).toBe("");
  });
});
