import { parser as javascript } from "@lezer/javascript";
import { parser as python } from "@lezer/python";
import { describe, expect, it } from "vitest";
import { outlineOf } from "./outline";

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
      { name: "Orders", kind: "class", line: 6, depth: 0 },
      { name: "__init__", kind: "method", line: 7, depth: 1 },
      { name: "save", kind: "method", line: 10, depth: 1 },
      { name: "one", kind: "function", line: 11, depth: 2 },
      { name: "handler", kind: "function", line: 16, depth: 0 },
    ]);
  });

  it("lists JavaScript's function and class declarations and methods", () => {
    expect(outlineOf(javascript.parse(JAVASCRIPT), JAVASCRIPT)).toEqual([
      { name: "run", kind: "function", line: 2, depth: 0 },
      { name: "Store", kind: "class", line: 3, depth: 0 },
      { name: "save", kind: "method", line: 3, depth: 1 },
    ]);
  });
});
