import { describe, expect, it } from "vitest";
import { blockerWords, type Denied, readDenied, requestText, servicePolicy, smallestPolicy } from "./denied";

const USER = "User: arn:aws:sts::123456789012:assumed-role/notebook-role/i-0abc is not authorized to perform:";
const FUNCTION = "arn:aws:lambda:us-east-1:123456789012:function:orders-etl";
const MISSING = `Couldn't read orders-etl: AWS refused it (AccessDeniedException): ${USER} lambda:GetFunction on resource: ${FUNCTION} because no identity-based policy allows the lambda:GetFunction action`;

function denied(text: string): Denied {
  const read = readDenied(text);
  if (!read) throw new Error(`nothing read from: ${text}`);
  return read;
}

describe("readDenied", () => {
  it("reads who, what and on what from AWS's sentence", () => {
    expect(readDenied(MISSING)).toEqual({
      action: "lambda:GetFunction",
      who: "the role notebook-role",
      account: "123456789012",
      resource: FUNCTION,
      blocker: "",
      isExplicit: false,
      doing: "Couldn't read orders-etl",
    });
  });

  it("knows a user, and a call that's about no one thing", () => {
    const read = denied(
      "User: arn:aws:iam::123456789012:user/team/bo is not authorized to perform: ec2:DescribeVpcs because no identity-based policy allows it",
    );
    expect([read.who, read.resource]).toEqual(["the user bo", "*"]);
  });

  it("reads a quoted ARN and one that ends a sentence", () => {
    expect(denied(`${USER} s3:ListBucket on resource: "arn:aws:s3:::acme-raw" because`).resource).toBe(
      "arn:aws:s3:::acme-raw",
    );
    expect(denied(`${USER} sqs:listqueues on resource: ${FUNCTION}. README lists it.`).resource).toBe(FUNCTION);
  });

  it("reads the permission the server's own words name", () => {
    const file = denied("Your AWS role can't read s3://acme-raw/in/a.csv: it needs s3:GetObject on it.");
    expect([file.action, file.resource]).toEqual(["s3:GetObject", "arn:aws:s3:::acme-raw/in/a.csv"]);
    const bucket = denied(
      "Your AWS role isn't allowed to list this (on arn:aws:s3:::acme-raw, prefix in/): it needs s3:ListBucket.",
    );
    expect(bucket.resource).toBe("arn:aws:s3:::acme-raw");
    const list = denied(
      "Couldn't list the functions in us-east-1 (AccessDeniedException; needs lambda:ListFunctions).",
    );
    expect([list.action, list.resource, list.who]).toEqual(["lambda:ListFunctions", "*", ""]);
  });

  it("asks for a bucket, not a folder, when listing one", () => {
    expect(denied("Couldn't list s3://acme-raw/in/: AWS refused it (AccessDenied); needs s3:ListBucket").resource).toBe(
      "arn:aws:s3:::acme-raw",
    );
  });

  it("leaves every other error alone", () => {
    expect(readDenied("Couldn't read orders-etl: Failed to fetch")).toBeNull();
    expect(readDenied("AccessDeniedException: You don't have access to the model.")).toBeNull();
    expect(readDenied("ExpiredToken: The security token included in the request is expired")).toBeNull();
    expect(readDenied("This needs the page's token: open the link the terminal printed.")).toBeNull();
  });
});

describe("blockerWords", () => {
  it("says nothing when adding the permission is the fix", () => {
    expect(blockerWords(denied(MISSING))).toBe("");
  });

  it("says a denial wins over a permission", () => {
    const read = denied(`${USER} s3:GetObject on resource: "x" with an explicit deny in a service control policy`);
    expect(blockerWords(read)).toContain("service control policy denies s3:GetObject outright");
  });

  it("says when a boundary has to allow it too", () => {
    const read = denied(`${USER} s3:GetObject because no permissions boundary allows the s3:GetObject action`);
    expect(blockerWords(read)).toContain("permissions boundary leaves s3:GetObject out");
  });
});

describe("the policies", () => {
  it("allows just what was refused, on what it was refused on", () => {
    expect(JSON.parse(smallestPolicy(denied(MISSING))).Statement).toEqual([
      { Effect: "Allow", Action: "lambda:GetFunction", Resource: FUNCTION },
    ]);
  });

  it("allows what the service reads, and the refused action once", () => {
    const reads = ["lambda:ListFunctions", "lambda:GetFunction"];
    expect(JSON.parse(servicePolicy(denied(MISSING), reads)).Statement[0].Action).toEqual(reads);
    const start = denied("AWS refused it (AccessDeniedException); needs states:StartExecution");
    expect(JSON.parse(servicePolicy(start, reads)).Statement[0].Action).toEqual([...reads, "states:StartExecution"]);
  });

  it("goes in a message that says who needs it", () => {
    const text = requestText(denied(MISSING), "{}");
    expect(text).toContain("to the role notebook-role in AWS account 123456789012?");
    expect(text).toContain("{}");
  });
});
