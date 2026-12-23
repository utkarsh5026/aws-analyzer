import { describe, expect, it } from "vitest";
import type { Change, Release, WhatsNew } from "../api/whatsNew";
import {
  countChanges,
  highlights,
  isNewer,
  releaseDate,
  releasesBrought,
  updateFrom,
  whatsNewAddress,
  whatsNewRoute,
} from "./whatsNew";

const change = (text: string): Change => ({
  service: "",
  headline: [{ text, code: false, bold: true, italic: false, href: "" }],
  points: [],
  pulls: [],
});
const release = (version: string, isNew: boolean, groups: Record<string, string[]>): Release => ({
  version,
  date: version ? "2026-12-22" : "",
  is_new: isNew,
  groups: Object.entries(groups).map(([title, names]) => ({ title, changes: names.map(change) })),
});
const NEWS: WhatsNew = {
  version: "0.10.0",
  since: "0.8.0",
  earlier: 0,
  releases: [
    release("", true, { Added: ["not out yet"] }),
    release("0.10.0", true, { Fixed: ["a fix"], Added: ["one"] }),
    release("0.9.0", true, { Added: ["two"] }),
    release("0.8.0", false, { Added: ["old"] }),
  ],
};
const names = (changes: Change[]) => changes.map((each) => each.headline[0]?.text);

describe("isNewer", () => {
  it("compares numbers, not text", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("0.9.0", "0.10.0")).toBe(false);
    expect(isNewer("1.0", "1.0.0")).toBe(false);
  });
});

describe("updateFrom", () => {
  it("tells about a version newer than the one last seen", () => {
    expect(updateFrom("0.8.0", "0.10.0", true)).toEqual({ since: "0.8.0" });
  });
  it("says nothing for the same version, an older one, or none", () => {
    expect(updateFrom("0.10.0", "0.10.0", true)).toBeNull();
    expect(updateFrom("0.11.0", "0.10.0", true)).toBeNull();
    expect(updateFrom("0.8.0", "", true)).toBeNull();
  });
  it("tells someone who used the page before versions were kept, but not someone new", () => {
    expect(updateFrom(null, "0.10.0", true)).toEqual({ since: "" });
    expect(updateFrom(null, "0.10.0", false)).toBeNull();
  });
});

describe("the releases an upgrade brought", () => {
  it("are every released one since the version before it", () => {
    expect(releasesBrought(NEWS).map((each) => each.version)).toEqual(["0.10.0", "0.9.0"]);
  });
  it("are only the one running when the version before it is unknown", () => {
    expect(releasesBrought({ ...NEWS, since: "" }).map((each) => each.version)).toEqual(["0.10.0"]);
  });
  it("are counted, and named with what was added first", () => {
    const brought = releasesBrought(NEWS);
    expect(countChanges(brought)).toBe(3);
    expect(names(highlights(brought))).toEqual(["one", "two", "a fix"]);
    expect(names(highlights(brought, 1))).toEqual(["one"]);
  });
});

describe("highlights", () => {
  it("name a different service each before a second change of one", () => {
    const about = (service: string, text: string) => ({ ...change(text), service });
    const added = [about("s3", "a"), about("s3", "b"), about("vpc", "c")];
    const only: Release = { ...release("0.10.0", true, {}), groups: [{ title: "Added", changes: added }] };
    expect(names(highlights([only]))).toEqual(["a", "c", "b"]);
  });
});

describe("addresses and dates", () => {
  it("carry the version", () => {
    expect(whatsNewRoute("0.8.0")).toBe("#/whats-new?since=0.8.0");
    expect(whatsNewRoute("")).toBe("#/whats-new");
    expect(whatsNewAddress("0.8.0", 10)).toBe("api/whats-new?since=0.8.0&count=10");
  });
  it("read as a day", () => {
    expect(releaseDate("2026-12-22")).toBe("22 December 2026");
  });
});
