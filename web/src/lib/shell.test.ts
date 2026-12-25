import { describe, expect, it } from "vitest";
import { isAwsCli, shellLines, snippetLanguage } from "./shell";

const text = (command: string) =>
  shellLines(command)
    .map((line) => line.map((piece) => piece.text).join(""))
    .join("\n");
const styleOf = (command: string, piece: string) =>
  shellLines(command)
    .flat()
    .find((each) => each.text === piece)?.style;

const RULE = `# clear old versions
aws s3api put-bucket-lifecycle-configuration --bucket acme-raw \\
  --lifecycle-configuration '{
  "Rules": [{"ID": "a", "Days": 30, "On": true}]
}' && echo "done $HOME" | tee out.txt`;

describe("a shell command in colour", () => {
  it("keeps every character, whatever it's given", () => {
    const odd = [
      "",
      "\n",
      "aws s3 ls 'never closed",
      'echo "a\\"b" \\',
      "a='x'\"y\"$(date) > out 2>&1",
      "$",
      "é ✓\n\n#",
    ];
    for (const command of [RULE, ...odd]) expect(text(command)).toBe(command);
  });

  it("tells the program, what it does, its options and its values apart", () => {
    const command = "aws s3 cp s3://acme-raw/a.csv ./a.csv --expires-in 3600 --region=eu-west-1 --profile <profile>";
    expect(styleOf(command, "aws")).toContain("tok-keyword");
    expect(styleOf(command, "s3")).toBe("tok-function");
    expect(styleOf(command, "cp")).toBe("tok-function");
    expect(styleOf(command, "s3://acme-raw/a.csv")).toBe("tok-url");
    expect(styleOf(command, "./a.csv")).toBe("");
    expect(styleOf(command, "3600")).toBe("tok-number");
    expect(styleOf(command, "--region")).toContain("tok-typeName");
    expect(styleOf(command, "<profile>")).toBe("tok-meta");
  });

  it("colours the JSON inside quotes, and starts again after a comment, && and |", () => {
    expect(styleOf(RULE, "# clear old versions")).toBe("tok-comment");
    expect(styleOf(RULE, "aws")).toContain("tok-keyword");
    expect(styleOf(RULE, '"Rules"')).toBe("tok-propertyName");
    expect(styleOf(RULE, "30")).toBe("tok-number");
    expect(styleOf(RULE, "true")).toBe("tok-bool");
    expect(styleOf(RULE, "echo")).toContain("tok-keyword");
    expect(styleOf(RULE, "tee")).toContain("tok-keyword");
  });

  it("doesn't take a # inside a word for a comment", () => {
    expect(styleOf("aws s3 ls s3://b/a#1", "s3://b/a#1")).toBe("tok-url");
  });
});

describe("a snippet's language", () => {
  it("is read from how it starts", () => {
    expect(snippetLanguage(RULE)).toBe("shell");
    expect(snippetLanguage("# keep the first\nimport boto3")).toBe("python");
    expect(snippetLanguage("s3 = boto3.client('s3')")).toBe("python");
    expect(snippetLanguage('{"Version": "2012-10-17"}')).toBe("json");
    expect(snippetLanguage('"Retry": [{"MaxAttempts": 3}]')).toBe("json");
    expect(snippetLanguage("The bucket is empty.")).toBe("");
  });

  it("knows the AWS CLI's commands", () => {
    expect(isAwsCli(RULE)).toBe(true);
    expect(isAwsCli("aws-analyzer serve")).toBe(false);
  });
});
