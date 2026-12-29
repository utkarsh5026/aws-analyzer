import { describe, expect, it } from "vitest";
import { layOutCommand } from "./shellLayout";

const ROLE = "aws iam put-role-policy --role-name acme-lambda-role --policy-name read-orders --policy-document ";
const POLICY =
  '{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": ["s3:GetObject"], ' +
  '"Resource": "arn:aws:s3:::acme-orders-archive/*"}]}';

/** The command back on one line, as a shell joins it. */
const joined = (command: string) => command.replace(/ \\\n +/g, " ");

describe("a long AWS CLI command over several lines", () => {
  it("puts each option on a line of its own, the operation and what it acts on first", () => {
    const command = "aws s3 cp s3://acme-raw/a.csv s3://acme-raw/b.csv --storage-class STANDARD --region us-east-1";
    const shown = layOutCommand(command);
    expect(shown).toBe(
      [
        "aws s3 cp s3://acme-raw/a.csv s3://acme-raw/b.csv \\",
        "    --storage-class STANDARD \\",
        "    --region us-east-1",
      ].join("\n"),
    );
    expect(joined(shown)).toBe(command);
  });

  it("opens the JSON it's given only as far as it has to", () => {
    expect(layOutCommand(`${ROLE}'${POLICY}'`)).toBe(
      [
        "aws iam put-role-policy \\",
        "    --role-name acme-lambda-role \\",
        "    --policy-name read-orders \\",
        "    --policy-document '{",
        '      "Version": "2012-10-17",',
        '      "Statement": [',
        "        {",
        '          "Effect": "Allow",',
        '          "Action": ["s3:GetObject"],',
        '          "Resource": "arn:aws:s3:::acme-orders-archive/*"',
        "        }",
        "      ]",
        "    }'",
      ].join("\n"),
    );
  });

  it("keeps the JSON's values as they were written, long numbers and escapes too", () => {
    const json =
      '{"Id":12345678901234567890,"Empty":{},"Format":"{\\"a, b\\": \\"[c]\\"}","Filler":"0123456789 0123456789"}';
    const shown = layOutCommand(`${ROLE}'${json}'`);
    expect(shown).toContain('"Id": 12345678901234567890,');
    expect(shown).toContain('"Empty": {},');
    expect(shown).toContain('"Format": "{\\"a, b\\": \\"[c]\\"}",');
    expect(JSON.parse(shown.slice(shown.indexOf("'") + 1, -1))).toEqual(JSON.parse(json));
  });

  it("leaves quoted text that isn't whole JSON alone", () => {
    const command = `${ROLE}'{"Sid": "it'"'"'s --not an option", "More": "0123456789 0123456789 0123456789"}'`;
    expect(joined(layOutCommand(command))).toBe(command);
  });

  it("starts the next command after && on its own line, and keeps a pipe and a $(...) whole", () => {
    const command =
      "aws ec2 describe-vpcs --vpc-ids $(aws ec2 describe-vpcs --query id) | jq . && aws sts get-caller-identity --output json";
    expect(layOutCommand(command)).toBe(
      [
        "aws ec2 describe-vpcs \\",
        "    --vpc-ids $(aws ec2 describe-vpcs --query id) | jq . &&",
        "aws sts get-caller-identity \\",
        "    --output json",
      ].join("\n"),
    );
  });

  it("keeps a comment, and lays out only the lines that are too long", () => {
    const short = "aws s3 ls s3://acme-raw/ --recursive";
    const long = "aws logs put-retention-policy --log-group-name /aws/lambda/orders-etl --retention-in-days 30";
    expect(layOutCommand(`# look first\n${short}\n${long}`)).toBe(
      [
        "# look first",
        short,
        "aws logs put-retention-policy \\",
        "    --log-group-name /aws/lambda/orders-etl \\",
        "    --retention-in-days 30",
      ].join("\n"),
    );
  });

  it("leaves a short command, one already laid out and another program's as they are", () => {
    const laidOut = `aws dynamodb query \\\n  --table-name orders --key-condition-expression '${"x".repeat(80)}'`;
    const others = [
      "aws s3 ls s3://acme-raw/ --recursive",
      laidOut,
      `curl --header '${"x".repeat(80)}' --get https://a.b`,
      "",
    ];
    for (const command of others) expect(layOutCommand(command)).toBe(command);
  });
});
