import { describe, expect, it } from "vitest";
import type { PageFile } from "../api/code";
import {
  besideFunction,
  findEverywhere,
  functionAsked,
  functionsOpen,
  MOST_FUNCTIONS,
  readTab,
  relatedFirst,
  shownFunction,
  tabKey,
  withFunction,
  withoutFunction,
  withoutTabsOf,
} from "./codeWorkspace";

const HOME = "orders-etl";

function own(path: string): PageFile {
  return { path, size: 10, kind: "own" };
}

describe("the functions open", () => {
  it("are the page's own first, then the ones listed and the ones a file is shown of", () => {
    expect(functionsOpen(HOME, {})).toEqual([HOME]);
    expect(functionsOpen(HOME, { with: "report-api, churn,orders-etl", fn: "churn" })).toEqual([
      HOME,
      "report-api",
      "churn",
    ]);
    expect(functionsOpen(HOME, { besidefn: "report-api" })).toEqual([HOME, "report-api"]);
  });

  it("are never more than the most", () => {
    const many = Array.from({ length: 20 }, (_, at) => `fn-${at}`).join(",");
    expect(functionsOpen(HOME, { with: many })).toHaveLength(MOST_FUNCTIONS);
  });

  it("say whose file is in front and beside", () => {
    expect(shownFunction(HOME, {})).toBe(HOME);
    expect(shownFunction(HOME, { fn: "churn" })).toBe("churn");
    expect(besideFunction(HOME, {})).toBe("");
    expect(besideFunction(HOME, { beside: "db.py" })).toBe(HOME);
    expect(besideFunction(HOME, { besidefn: "churn" })).toBe("churn");
  });

  it("open one once and close it with its files", () => {
    expect(withFunction(HOME, { with: "churn" }, "report-api")).toBe("churn,report-api");
    expect(withFunction(HOME, { with: "churn" }, "churn")).toBe("churn");
    expect(withFunction(HOME, {}, HOME)).toBe("");
    const args = { with: "churn,report-api", fn: "churn", file: "a.py", besidefn: "report-api", beside: "index.mjs" };
    expect(withoutFunction(HOME, args, "churn")).toEqual({ with: "report-api", fn: "", file: "", line: "" });
    expect(withoutFunction(HOME, args, "report-api")).toEqual({ with: "churn", besidefn: "", beside: "" });
  });
});

describe("tabs of several functions", () => {
  it("tell two functions' files of one name apart", () => {
    const key = tabKey({ of: "churn", file: "src/app.py" });
    expect(readTab(key)).toEqual({ of: "churn", file: "src/app.py" });
    expect(tabKey({ of: "churn", file: "" })).toBe("");
    expect(withoutTabsOf([key, "orders-etl/src/app.py"], "churn")).toEqual(["orders-etl/src/app.py"]);
  });

  it("are found by name in every function, the one in front first", () => {
    const packages = new Map([
      [HOME, [own("app.py"), own("db.py")]],
      ["churn", [own("app.py")]],
    ]);
    expect(findEverywhere(packages, "app", "churn").map((each) => each.of)).toEqual(["churn", HOME]);
    expect(findEverywhere(packages, "db", "churn").map((each) => each.of)).toEqual([HOME]);
  });
});

describe("functionAsked", () => {
  it("reads the name out of an ARN or a console link", () => {
    expect(functionAsked("arn:aws:lambda:us-east-1:123456789012:function:orders-etl:live")).toBe("orders-etl");
    const link = "https://us-east-1.console.aws.amazon.com/lambda/home?region=us-east-1#/functions/report-api?tab=code";
    expect(functionAsked(link)).toBe("report-api");
    expect(functionAsked(" orders ")).toBe("orders");
  });
});

describe("relatedFirst", () => {
  it("puts the functions named alike first and keeps the others' order", () => {
    const names = ["billing", "orders-api", "report-api", "orders-etl-retry"].map((name) => ({ name }));
    expect(relatedFirst(names, "orders-etl").map(({ name }) => name)).toEqual([
      "orders-etl-retry",
      "orders-api",
      "billing",
      "report-api",
    ]);
  });
});
