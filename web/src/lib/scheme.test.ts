import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEME, SCHEMES, schemeFrom } from "./scheme";

describe("scheme", () => {
  it("reads a kept scheme back, anything else as the default", () => {
    expect(schemeFrom("indigo")).toBe("indigo");
    expect(schemeFrom(null)).toBe(DEFAULT_SCHEME);
    expect(schemeFrom("purple")).toBe(DEFAULT_SCHEME);
  });

  it("names each scheme once, the default among them", () => {
    const keys = SCHEMES.map((scheme) => scheme.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(DEFAULT_SCHEME);
  });

  it("has light and dark colours in schemes.css for every scheme but the default", () => {
    const css = readFileSync(new URL("../styles/schemes.css", import.meta.url), "utf8");
    for (const { key } of SCHEMES.filter((scheme) => scheme.key !== DEFAULT_SCHEME)) {
      expect(css).toContain(`:root[data-scheme="${key}"] {`);
      expect(css).toContain(`:root[data-scheme="${key}"][data-theme="dark"] {`);
    }
  });
});
