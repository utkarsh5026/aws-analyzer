import { describe, expect, it } from "vitest";
import type { SettingField } from "../api/chat";
import {
  boxValue,
  commonToAdd,
  fieldsInUse,
  findFields,
  startingValues,
  startValue,
  takesText,
  valuesFromText,
  withValue,
} from "./settings";

function field(key: string, more: Partial<SettingField> = {}): SettingField {
  return {
    key,
    label: key,
    doc: "",
    group: "Retrieval",
    kind: "text",
    choices: [],
    low: null,
    high: null,
    where: key,
    default: null,
    common: false,
    placeholder: "",
    container: "",
    ...more,
  };
}

const n = field("n", { kind: "integer", low: 1, high: 100, default: 5, common: true, doc: "How many passages" });
const searchType = field("search_type", { kind: "choice", choices: ["HYBRID", "SEMANTIC"], common: true });
const filter = field("filter", { kind: "json", doc: "Only passages whose metadata matches" });
const stop = field("stop_sequences", { kind: "list", group: "Generation", doc: "Text that ends the answer" });
const latency = field("latency", { kind: "boolean", where: "generationConfiguration.performanceConfig.latency" });
const fields = [n, searchType, filter, stop, latency];

describe("boxValue and startValue", () => {
  it("shows a value as its box holds it", () => {
    expect(boxValue(5, "integer")).toBe("5");
    expect(boxValue({ equals: { key: "a", value: 1 } }, "json")).toBe(
      '{\n  "equals": {\n    "key": "a",\n    "value": 1\n  }\n}',
    );
    expect(boxValue(["END", "STOP"], "list")).toBe("END\nSTOP");
    expect(boxValue(true, "boolean")).toBe(true);
    expect(boxValue(null, "text")).toBe("");
  });
  it("starts a new setting at its default, else its first choice", () => {
    expect(startValue(n)).toBe("5");
    expect(startValue(searchType)).toBe("HYBRID");
    expect(startValue(latency)).toBe(false);
    expect(startValue(filter)).toBe("");
  });
});

describe("startingValues and valuesFromText", () => {
  it("keeps only settings there are", () => {
    expect(startingValues({ n: 5, gone: 1 }, fields)).toEqual({ n: "5" });
    expect(valuesFromText('{"n":"10","latency":true,"gone":"x","filter":3}', fields)).toEqual({
      n: "10",
      latency: true,
    });
    expect(valuesFromText("not json", fields)).toBeNull();
    expect(valuesFromText(null, fields)).toBeNull();
  });
});

describe("withValue", () => {
  it("adds, changes and takes out a setting", () => {
    expect(withValue({ n: "5" }, "search_type", "HYBRID")).toEqual({ n: "5", search_type: "HYBRID" });
    expect(withValue({ n: "5" }, "n", null)).toEqual({});
  });
});

describe("the settings to add", () => {
  it("lists those in use in the server's order, and the common ones left", () => {
    expect(fieldsInUse(fields, { search_type: "HYBRID", n: "5" }).map((each) => each.key)).toEqual([
      "n",
      "search_type",
    ]);
    expect(commonToAdd(fields, { n: "5" }).map((each) => each.key)).toEqual(["search_type"]);
  });
  it("finds settings by every word, names first, leaving out those in use", () => {
    expect(findFields(fields, {}, "passages").map((each) => each.key)).toEqual(["n", "filter"]);
    expect(findFields(fields, {}, "search").map((each) => each.key)).toEqual(["search_type"]);
    expect(findFields(fields, {}, "stop").map((each) => each.key)).toEqual(["stop_sequences"]);
    expect(findFields(fields, {}, "latency performance").map((each) => each.key)).toEqual(["latency"]);
    expect(findFields(fields, { n: "5" }, "passages").map((each) => each.key)).toEqual(["filter"]);
    expect(findFields(fields, {}, "  ")).toEqual([]);
  });
});

describe("takesText", () => {
  it("says a setting's range or choices", () => {
    expect(takesText(n)).toBe("1 to 100");
    expect(takesText(searchType)).toBe("HYBRID · SEMANTIC");
    expect(takesText(stop)).toBe("one per line");
    expect(takesText(latency)).toBe("");
  });
});
