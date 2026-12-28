import { describe, expect, it } from "vitest";
import type { PageFile } from "../api/code";
import {
  asWorkspace,
  besideFunction,
  findEverywhere,
  functionAsked,
  functionLabel,
  functionsOpen,
  isWorkspace,
  joinWorkspace,
  MOST_FUNCTIONS,
  NO_FUNCTION,
  readTab,
  relatedFirst,
  shownFunction,
  tabKey,
  tabsOfOpen,
  withFunction,
  withoutFunction,
  workspaceRoute,
} from "./codeWorkspace";
import { parseRoute } from "./route";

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

describe("the code editor's own page", () => {
  it("has only the functions its address lists, the first in front", () => {
    const args = { with: "churn,report-api" };
    expect(functionsOpen(NO_FUNCTION, args)).toEqual(["churn", "report-api"]);
    expect(shownFunction(NO_FUNCTION, args)).toBe("churn");
    expect(functionsOpen(NO_FUNCTION, {})).toEqual([]);
    expect(shownFunction(NO_FUNCTION, {})).toBe("");
    expect(isWorkspace(parseRoute(workspaceRoute(args)))).toBe(true);
    expect(isWorkspace(parseRoute("#/lambda_functions/list"))).toBe(false);
  });

  it("closes the function in front though no option names it", () => {
    const args = { with: "churn,report-api", file: "app.py" };
    expect(withoutFunction(NO_FUNCTION, args, "churn")).toEqual({ with: "report-api", fn: "", file: "", line: "" });
  });

  it("takes over what a function's page showed", () => {
    const args = { tab: "code", editor: "1", file: "etl.py", beside: "db.py", with: "churn" };
    const taken = asWorkspace(HOME, args);
    expect(taken).toEqual({ file: "etl.py", beside: "db.py", besidefn: HOME, fn: HOME, with: "orders-etl,churn" });
  });

  it("joins the functions it has, the newest in front", () => {
    const before = { with: "churn", fn: "churn", file: "a.py", line: "3" };
    const joined = joinWorkspace(before, { with: "orders-etl", fn: HOME });
    expect(joined).toEqual({ with: "churn,orders-etl", fn: HOME });
    const again = joinWorkspace({ with: "churn,billing" }, { with: "churn", fn: "churn" });
    expect(again).toEqual({ with: "churn,billing", fn: "churn" });
    expect(joinWorkspace(before, { with: "orders-etl" })).toEqual({ ...before, with: "churn,orders-etl" });
  });

  it("makes room by closing the ones opened first, and their file beside", () => {
    const many = Array.from({ length: MOST_FUNCTIONS }, (_, at) => `fn-${at}`);
    const joined = joinWorkspace({ with: many.join(","), beside: "a.py", besidefn: "fn-0" }, { with: HOME, fn: HOME });
    expect(joined.with?.split(",")).toEqual([...many.slice(1), HOME]);
    expect(joined.besidefn).toBe("");
  });

  it("calls a function kept by its ARN by its name", () => {
    expect(functionLabel("arn:aws:lambda:eu-west-1:123456789012:function:orders-etl")).toBe(HOME);
    expect(functionLabel("churn")).toBe("churn");
  });
});

describe("tabs of several functions", () => {
  it("tell two functions' files of one name apart", () => {
    const key = tabKey({ of: "churn", file: "src/app.py" });
    expect(readTab(key)).toEqual({ of: "churn", file: "src/app.py" });
    expect(tabKey({ of: "churn", file: "" })).toBe("");
    expect(tabsOfOpen([key, "orders-etl/src/app.py"], [HOME])).toEqual(["orders-etl/src/app.py"]);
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
