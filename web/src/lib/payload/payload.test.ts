import { gzipSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepColumns, keptColumns } from "./columnChoice";
import { compare } from "./compare";
import { readPayload, sourceOf } from "./detect";
import { pythonFor, withImports } from "./python";
import { columnKinds, isGrid, isManyNumbers, isRows, tablesOf } from "./shape";
import { own, type Payload, type Plain, pathKey, type Special, valueAt } from "./types";
import { holds, momentOf, summaryOf, traceStory } from "./words";

const read = (value: Plain) => readPayload(value, 'item["body"]');
const kindOf = async (value: Plain) => (await read(value)).kind;
const packed = (text: string) => gzipSync(Buffer.from(text)).toString("base64");

describe("what a value holds", () => {
  it.each<[string, Plain]>([
    ["json", '{"a": 1}'],
    ["lines", '{"a": 1}\n{"a": 2}'],
    ["xml", '<?xml version="1.0"?><a><b>1</b></a>'],
    ["yaml", "route: express\nsteps:\n  - name: pick\n"],
    ["csv", "sku,qty,price\nA,1,2.5\nB,2,3.5\n"],
    ["trace", 'Traceback (most recent call last):\n  File "/var/task/a.py", line 4, in handler\n    go()\nKeyError: 1'],
    ["map", { a: 1 }],
    ["list", [1, 2]],
    ["broken", '{"order": {"id": 1, "lines": [{"sku": "A"}, {"sku":'],
    ["guarded", '<!DOCTYPE z [<!ENTITY a "ha">]><z>&a;</z>'],
  ])("is %s", async (kind, value) => {
    expect(await kindOf(value)).toBe(kind);
  });

  it.each([
    "Note: call back.\nReason: the box was wet.",
    "she said {maybe} <3 and 50% off",
    "deadbeef",
    "2026-05-28",
    "12",
  ])("leaves %j as text", async (value) => {
    expect(await kindOf(value)).toBe("text");
  });

  it("unwraps one layer after another, and what's inside a value", async () => {
    const payload = await read(packed('{"Message": "{\\"id\\": 7, \\"city\\": \\"Pune\\"}"}'));
    expect(payload.steps).toEqual(["base64", "gzip", "JSON"]);
    expect(payload.inner.get("Message")?.value).toEqual({ id: 7, city: "Pune" });
    expect(pythonFor(payload.inner.get("Message") as Payload, ["id"])).toBe(
      'json.loads(json.loads(gzip.decompress(base64.b64decode(item["body"])).decode())["Message"])["id"]',
    );
  });

  it("stops a compressed value that opens to far more than it stores", async () => {
    const payload = await readPayload(packed(" ".repeat(300_000)), "x", undefined, { openedMost: 100_000 });
    expect(payload.kind).toBe("packed");
  });

  it("shows JSON nested past reading as it's written", async () => {
    const payload = await read(`${'{"a":'.repeat(500)}1${"}".repeat(500)}`);
    expect(payload).toMatchObject({ kind: "deep", levels: 500 });
  });

  it("keeps the digits a JavaScript number would lose", async () => {
    const payload = await read('{"big": 12345678901234567890}');
    expect(String(valueAt(payload.value, ["big"]))).toBe("12345678901234567890");
    expect(sourceOf(payload)).toContain("12345678901234567890");
  });

  it("says which names are written twice", async () => {
    expect((await read('{"twice": 1, "twice": 2}')).repeated).toEqual(["twice"]);
  });
});

describe("the Python that reaches a value", () => {
  it("quotes names and imports what it needs", async () => {
    const payload = await read('{"a\\"b": [1, 2]}');
    const python = pythonFor(payload, ['a"b', "1"]);
    expect(python).toBe('json.loads(item["body"])["a\\"b"][1]');
    expect(withImports(python)).toMatch(/^import json\n/);
  });

  it("sorts a set, which has no order to index", async () => {
    const special = new Map<string, Special>([["", "set"]]);
    const payload = await readPayload(["a", "b"], 'item["tags"]', special);
    expect(pythonFor(payload, ["1"])).toContain('sorted(item["tags"])');
  });
});

describe("how values are laid out", () => {
  const rows = Array.from({ length: 5 }, (_, at) => ({
    id: at,
    ...Object.fromEntries(Array.from({ length: 20 }, (_each, column) => [`c${column}`, at * column + column])),
    currency: "EUR",
    note: null,
  }));

  it("shows a wide table's telling columns and names the rest once", () => {
    const kinds = columnKinds(rows);
    expect(kinds.shown).toHaveLength(7);
    expect(kinds.shown).toContain("id");
    expect(kinds.same).toContain("currency");
    expect(kinds.empty).toEqual(["note"]);
  });

  it("makes a table for each kind of thing, one for few columns, and none when nothing's shared", () => {
    const click = { type: "click", x: 1, y: 2, target: "a", page: "b" };
    const buy = { type: "buy", sku: "a", qty: 1, price: 2, coupon: "c" };
    expect(tablesOf([click, buy, click]).map(({ name }) => name)).toEqual(["buy", "click"]);
    expect(
      tablesOf([
        { name: "pick", timeout: 30 },
        { name: "pack", retries: 2 },
      ]),
    ).toHaveLength(1);
    const strangers = Array.from({ length: 40 }, (_, at) => ({ [`a${at}`]: 1, [`b${at}`]: 2 }));
    expect(tablesOf(strangers)).toEqual([]);
  });

  it.each<[string, Plain, boolean]>([
    ["a list of one short map", [{ sku: "A1", qty: 2 }], true],
    ["a list of one map with one key", [{ sku: "A1" }], true],
    ["a list of two maps, whatever they hold", [{ a: { b: 1 } }, { a: { b: 2 } }], true],
    ["one map holding another, which a cell would hide", [{ source: "s3", s3: { bucket: "acme" } }], false],
    ["one map with a long text, which a cell would cut", [{ note: "late ".repeat(20) }], false],
    ["one map too wide for a row", [Object.fromEntries(Array.from({ length: 9 }, (_, at) => [`c${at}`, at]))], false],
    ["one map of nothing", [{}], false],
    ["an empty list", [], false],
    ["a map", { sku: "A1" }, false],
  ])("tells whether %s is a table", (_said, value, isTable) => {
    expect(isRows(value)).toBe(isTable);
  });

  it("draws many numbers and grids as pictures", () => {
    const many = Array.from({ length: 300 }, (_, at) => at);
    expect(isManyNumbers(many)).toBe(true);
    expect(isManyNumbers([1, 2, 3])).toBe(false);
    expect(isGrid(Array.from({ length: 30 }, () => many))).toBe(true);
  });
});

describe("names JavaScript has of its own", () => {
  it("aren't found in a map that hasn't got them", () => {
    expect(own({} as Record<string, Plain>, "constructor")).toBeUndefined();
    expect(valueAt({ a: 1 }, ["toString"])).toBeUndefined();
  });

  it("are read when a payload does have them", async () => {
    const payload = await read('{"__proto__": {"admin": true}, "constructor": "c"}');
    expect(valueAt(payload.value, ["constructor"])).toBe("c");
    expect(valueAt(payload.value, ["__proto__", "admin"])).toBe(true);
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
  });
});

describe("words", () => {
  it("say what a payload holds", async () => {
    expect(summaryOf(await read('{"status": "failed", "total": 12}'))).toContain("failed");
  });

  it("find a name or a value however deep", () => {
    expect(holds("", { a: [{ b: "Pune" }] }, "pune")).toBe(true);
    expect(holds("", { a: [{ b: "Pune" }] }, "delhi")).toBe(false);
  });

  it("date an epoch time and nothing else", () => {
    expect(momentOf(1_779_962_531)).toContain("2026");
    expect(momentOf(412)).toBe("");
  });

  it("read a traceback from its end, to the last line of your own", () => {
    const story = traceStory(
      [
        "Traceback (most recent call last):",
        '  File "/var/task/app.py", line 8, in handler',
        "    charge()",
        '  File "/opt/python/requests/models.py", line 9, in check',
        "    raise HTTPError()",
        "requests.HTTPError: 402 Payment Required",
      ].join("\n"),
    );
    expect(story).toMatchObject({ error: "requests.HTTPError", message: "402 Payment Required", stoppedAt: 0 });
    expect(story.frames[1]?.isLibrary).toBe(true);
  });
});

it("compares two payloads value by value, whatever they're wrapped in", async () => {
  const one = await read('{"total": 1, "city": "Pune", "vip": true}');
  const other = await read(packed('{"total": 2, "city": "Pune"}'));
  const { changed, onlyInOne, same } = compare(one, other);
  expect(changed).toEqual([{ name: "total", one: "1", other: "2" }]);
  expect(onlyInOne.map(({ name }) => name)).toEqual(["vip"]);
  expect(same).toBe(1);
});

describe("the columns picked for a table", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    });
  });

  it("are remembered for that table, until they're let go", () => {
    keepColumns("orders", ["total", "note"]);
    expect(keptColumns("orders", ["status", "total", "note"])).toEqual(["total", "note"]);
    expect(keptColumns("users", ["total"])).toBeNull();
    keepColumns("orders", null);
    expect(keptColumns("orders", ["total"])).toBeNull();
  });
});

it("keys a path so names with dots stay apart", () => {
  expect(pathKey(["a.b"])).not.toBe(pathKey(["a", "b"]));
});
