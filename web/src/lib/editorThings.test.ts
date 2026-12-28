import { describe, expect, it } from "vitest";
import { functionLabel, functionsOpen, readTab, tabKey } from "./codeWorkspace";
import {
  asS3Text,
  bucketThing,
  cutNote,
  DEFINITION_FILE,
  definitionLinks,
  isFunctionThing,
  isTextFile,
  machineAsked,
  machineCode,
  machineMarks,
  machineThing,
  openingUri,
  readS3Typed,
  searchTexts,
  thingKind,
  thingPage,
  uriOf,
} from "./editorThings";

const DEFINITION = {
  name: "orders",
  arn: "arn:aws:states:us-east-1:123456789012:stateMachine:orders",
  type: "STANDARD",
  text: '{\n  "StartAt": "Charge"\n}',
  states: [{ name: "Charge", type: "Task", line: 2, depth: 0 }],
  calls: [{ line: 2, state: "Charge", function: "charge-card", ref: "charge-card" }],
};

describe("what can be open", () => {
  it("tells a function, a state machine and a bucket apart by name", () => {
    const names = ["orders-etl", "arn:aws:lambda:eu-west-1:1:function:x", machineThing("orders"), bucketThing("acme")];
    expect(names.map(thingKind)).toEqual(["function", "function", "machine", "bucket"]);
    expect(names.map(functionLabel)).toEqual(["orders-etl", "x", "orders", "acme"]);
    expect(isFunctionThing("")).toBe(false);
    expect(functionsOpen("", { with: names.join(",") })).toEqual(names);
  });

  it("places an S3 file by its bucket and key, whatever its key holds", () => {
    const uri = "s3://acme/raw/a, b=1/orders?.json";
    const { fn = "", file = "" } = openingUri(uri);
    expect(uriOf(fn, file)).toBe(uri);
    expect(readTab(tabKey({ of: fn, file }))).toEqual({ of: fn, file });
  });

  it("opens the page each has of its own", () => {
    expect(thingPage("orders-etl")).toContain("@function/orders-etl");
    expect(thingPage(machineThing("orders"))).toContain("@machine/orders");
    expect(decodeURIComponent(thingPage(bucketThing("acme"), "raw/a.json"))).toContain("uri=s3://acme/raw/");
  });

  it("takes text files, compressed or not, and leaves pictures and Parquet to S3", () => {
    expect(["a.py", "a.json", "a.csv.gz", "a.sql", "a.yaml", "a.log", "a.tf"].map(isTextFile)).not.toContain(false);
    expect(["a.parquet", "a.png", "a.pdf", "a.zip"].map(isTextFile)).not.toContain(true);
  });
});

describe("a file's text", () => {
  it("says how much of a big file is shown", () => {
    const text = asS3Text("x".repeat(1024), 4096, true);
    expect(cutNote("a.log", text)).toBe("Only the first 1.0 KB of 4.0 KB is shown, and searched.");
    expect(cutNote("a.log.gz", text)).toBe("Only the first 1.0 KB is shown, and searched.");
    expect(cutNote("a.log", asS3Text("x", 1, false))).toBe("");
  });

  it("isn't shown when it holds what no text does", () => {
    expect(asS3Text("PK\u0000", 3, false).text).toBeNull();
  });
});

describe("a definition", () => {
  it("is one file, its lines marked with the functions they run", () => {
    const page = machineCode(machineThing("orders"), DEFINITION);
    expect(page.files.map(({ path }) => path)).toEqual([DEFINITION_FILE]);
    expect(page.source).toBe(DEFINITION.text);
    expect(machineMarks(DEFINITION)[0]?.label).toBe("Runs charge-card");
    expect(definitionLinks(DEFINITION)).toEqual([{ line: 2, label: "Open charge-card", of: "charge-card" }]);
  });
});

describe("searchTexts", () => {
  const texts = [
    { file: "a.txt", text: "one\nTwo two\nthree" },
    { file: "b.txt", text: "none" },
  ];

  it("finds lines in any case, with the lines round them", () => {
    const { matches, total, files_matched } = searchTexts(texts, "two");
    expect([total, files_matched]).toEqual([1, 1]);
    expect(matches[0]).toMatchObject({
      file: "a.txt",
      line: 2,
      context: [
        [1, "one"],
        [2, "Two two"],
        [3, "three"],
      ],
    });
    expect(searchTexts(texts, "two two", { matchCase: true }).total).toBe(0);
  });

  it("reads a pattern only when asked, and says when it can't", () => {
    expect(searchTexts(texts, "^t.*e$").total).toBe(0);
    expect(searchTexts(texts, "^t.*e$", { isRegex: true }).total).toBe(1);
    expect(searchTexts(texts, "(", { isRegex: true }).note).toContain("isn't a regular expression");
  });
});

describe("what's typed to open", () => {
  it("reads an s3:// path as a folder and the start of a name", () => {
    expect(readS3Typed("s3://acme/raw/ord")).toEqual({ folder: "s3://acme/raw/", name: "ord" });
    expect(readS3Typed("s3://ac")).toEqual({ folder: "", name: "ac" });
    expect(readS3Typed("orders")).toBeNull();
  });

  it("finds a state machine's name in its ARN or console link", () => {
    expect(machineAsked(DEFINITION.arn)).toBe("orders");
    const link = `https://console.aws.amazon.com/states/home#/statemachines/view/${encodeURIComponent(DEFINITION.arn)}`;
    expect(machineAsked(link)).toBe("orders");
    expect(machineAsked(" 50% ord ")).toBe("50% ord");
  });
});
