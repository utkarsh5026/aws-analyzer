import { parser as javascript } from "@lezer/javascript";
import { parser as python } from "@lezer/python";
import { describe, expect, it } from "vitest";
import { outlineOf, pathAt } from "./outline";

const PYTHON = `import boto3

s3 = boto3.client("s3")


class Orders:
    def __init__(self, table):
        self.table = table

    def save(self, orders):
        def one(order):
            return order
        return [one(order) for order in orders]


def handler(event, context):
    return Orders("t").save(event["Records"])
`;

const JAVASCRIPT = `export const handler = async (event) => run(event);
function run(event) { return event; }
class Store { save(item) { return item; } }
`;

describe("a file's outline", () => {
  it("lists Python's classes, methods and functions with their lines and depth", () => {
    expect(outlineOf(python.parse(PYTHON), PYTHON)).toEqual([
      { name: "Orders", kind: "class", line: 6, last: 13, depth: 0 },
      { name: "__init__", kind: "method", line: 7, last: 8, depth: 1 },
      { name: "save", kind: "method", line: 10, last: 13, depth: 1 },
      { name: "one", kind: "function", line: 11, last: 12, depth: 2 },
      { name: "handler", kind: "function", line: 16, last: 17, depth: 0 },
    ]);
  });

  it("lists JavaScript's function and class declarations and methods", () => {
    expect(outlineOf(javascript.parse(JAVASCRIPT), JAVASCRIPT)).toEqual([
      { name: "run", kind: "function", line: 2, last: 2, depth: 0 },
      { name: "Store", kind: "class", line: 3, last: 3, depth: 0 },
      { name: "save", kind: "method", line: 3, last: 3, depth: 1 },
    ]);
  });
});

describe("where a line sits", () => {
  const labels = (words: string) =>
    pathAt(python.parse(PYTHON), PYTHON, PYTHON.indexOf(words)).map((step) => `${step.label}:${step.line}`);

  it("names the classes and functions around it, outermost first", () => {
    expect(labels("return order\n")).toEqual(["Orders:6", "save:10", "one:11"]);
    expect(labels("import boto3")).toEqual([]);
  });

  it("names a loop by its own words", () => {
    const text = "def run(rows):\n    for row in rows:\n        print(row)\n";
    const steps = pathAt(python.parse(text), text, text.indexOf("print"));
    expect(steps).toEqual([
      { label: "run", line: 1, isDefinition: true },
      { label: "for row in rows", line: 2, isDefinition: false },
    ]);
  });
});
