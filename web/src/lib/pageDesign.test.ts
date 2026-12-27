import { describe, expect, it } from "vitest";
import type { AgentPageInfo } from "../api/agent";
import { canRestyle, designFor, designsFrom, FIRST_DESIGN, styleOf, takesAccent, withDesign } from "./pageDesign";

const page = (more: Partial<AgentPageInfo> = {}): AgentPageInfo => ({
  id: "p1",
  title: "Why",
  size: 1,
  series: "p1",
  version: 1,
  what: "",
  changed: 0,
  style: "",
  styled: 0,
  parts: ["One"],
  ...more,
});
const NOTHING = designsFrom(null);
const PRINT = { style: "print", accent: "" };
const TEAL = { style: "compact", accent: "#0a7480" };

describe("designFor", () => {
  it("starts as Ember, and new pages look like the last one picked", () => {
    expect(designFor(page(), NOTHING)).toEqual(FIRST_DESIGN);
    const picked = withDesign(NOTHING, page(), TEAL);
    expect(designFor(page(), picked)).toEqual(TEAL);
    expect(designFor(page({ series: "p2" }), picked)).toEqual(TEAL);
  });

  it("takes the agent's choice until someone picks, and again when it's asked for later", () => {
    const chosen = page({ style: "print", styled: 1 });
    expect(designFor(chosen, withDesign(NOTHING, page({ series: "p2" }), TEAL))).toEqual(PRINT);
    const picked = withDesign(NOTHING, chosen, TEAL);
    expect(designFor(chosen, picked)).toEqual(TEAL);
    expect(designFor(page({ version: 2, style: "print", styled: 2 }), picked)).toEqual(PRINT);
  });
});

describe("what's kept", () => {
  it("comes back as it was, and anything else as nothing picked", () => {
    const picked = withDesign(NOTHING, page(), TEAL);
    expect(designsFrom(JSON.stringify(picked))).toEqual(picked);
    for (const bad of ["{", "3", "null", '{"last":{"style":"x"}}', '{"pages":{"p1":{"style":"print"},"p2":null}}']) {
      expect(designsFrom(bad)).toEqual(NOTHING);
    }
    const odd = designsFrom('{"last":{"style":"compact","accent":"red;x"}}');
    expect(odd.last).toEqual({ style: "compact", accent: "" });
  });

  it("holds only the newest pages", () => {
    let picked = NOTHING;
    for (let number = 0; number < 80; number += 1) picked = withDesign(picked, page({ series: `s${number}` }), TEAL);
    expect(Object.keys(picked.pages)).toHaveLength(60);
    expect(picked.pages.s79).toBeDefined();
  });
});

it("knows what each style takes", () => {
  expect([takesAccent(PRINT), takesAccent(TEAL)]).toEqual([false, true]);
  expect(styleOf(PRINT).title).toBe("Print");
  expect([canRestyle(page()), canRestyle(page({ parts: [] }))]).toEqual([true, false]);
});
