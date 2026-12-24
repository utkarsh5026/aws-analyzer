/**
 * What an error that says "not allowed" is really asking for, read from its own words (pure): the permission, who
 * needs it, on what, and what's in the way. AWS names all four in one long sentence; the server's own words name the
 * permission ("... needs s3:GetObject"). From those come the policy to add and the message to send whoever can add it.
 */

export interface Denied {
  /** The permission that's missing, as IAM names it: 'lambda:GetFunction'. */
  action: string;
  /** Who AWS refused, in words: 'the role notebook-role', '' when the error doesn't say. */
  who: string;
  /** The account they're in, '' when the error doesn't say. */
  account: string;
  /** The ARN it was asked of, '*' when the error names none. */
  resource: string;
  /** The kind of policy that says no by itself ('service control policy'), '' when a permission is only missing. */
  blocker: string;
  /** Whether that policy denies it outright; if not, it only leaves it out. */
  isExplicit: boolean;
  /** What the page was doing, when the error starts with it: "Couldn't read orders-etl". */
  doing: string;
}

const ACTION = String.raw`([a-z][a-z0-9-]*:[A-Za-z]\w+)`;
const REFUSED_ACTION = new RegExp(String.raw`not authorized to perform:?\s*${ACTION}`);
const NEEDED_ACTION = new RegExp(String.raw`\bneeds\s+(?:the\s+)?${ACTION}`);
const USER = /User:\s*(arn:\S+)/;
const RESOURCE = /on resource:\s*"?(arn:[^\s",;]+)/;
const S3_ARN = /arn:aws[\w-]*:s3:::[^\s",;)]+/;
const S3_PATH = /s3:\/\/([^\s",;)]+?)\/?(?=[:.,;)]?(?:\s|$))/;
const EXPLICIT = /explicit deny in an? ([\w -]*?(?:policy|boundary))/i;
const LEFT_OUT = /because no ([\w -]*?(?:policy|boundary)) allows/i;
const DOING = /^(Couldn['’]t .+?): /;

/** Policies that are the caller's or the thing's own: when one of these is missing an Allow, adding it is the fix. */
const FIXED_BY_ADDING = new Set(["identity-based policy", "resource-based policy"]);

/** 'arn:aws:sts::123456789012:assumed-role/notebook-role/i-0abc' -> 'the role notebook-role', in that account. */
function callerOf(arn: string): { who: string; account: string } {
  const [, , , , account = "", path = ""] = arn.split(":");
  const [kind, ...names] = path.split("/");
  if (kind === "assumed-role" && names[0]) return { who: `the role ${names[0]}`, account };
  if ((kind === "user" || kind === "role") && names.length) return { who: `the ${kind} ${names.at(-1)}`, account };
  return { who: arn, account };
}

/** What S3 was asked for, as the ARN a policy names: a file for an object's permission, else its bucket. */
function s3Resource(action: string, text: string): string {
  const arn = text.match(S3_ARN)?.[0] ?? "";
  const path = arn ? arn.split(":::")[1] : text.match(S3_PATH)?.[1];
  if (!path || action === "s3:ListAllMyBuckets") return "*";
  const isAboutObjects = action.includes("Object");
  return `arn:aws:s3:::${isAboutObjects ? path : path.split("/")[0]}`;
}

function resourceOf(action: string, text: string): string {
  const named = text.match(RESOURCE)?.[1];
  if (named) return named.replace(/\.$/, "");
  return action.startsWith("s3:") ? s3Resource(action, text) : "*";
}

/** The permission an error asks for, or null for an error that's about something else. */
export function readDenied(text: string): Denied | null {
  const action = (text.match(REFUSED_ACTION) ?? text.match(NEEDED_ACTION))?.[1];
  if (!action) return null;
  const user = text.match(USER)?.[1];
  const explicit = text.match(EXPLICIT)?.[1];
  const leftOut = text.match(LEFT_OUT)?.[1];
  const isLeftOutElsewhere = leftOut && !FIXED_BY_ADDING.has(leftOut.toLowerCase());
  return {
    action,
    ...(user ? callerOf(user) : { who: "", account: "" }),
    resource: resourceOf(action, text),
    blocker: explicit ?? (isLeftOutElsewhere ? leftOut : ""),
    isExplicit: explicit !== undefined,
    doing: text.match(DOING)?.[1] ?? "",
  };
}

/** What's in the way when adding the permission isn't enough by itself, '' when it is. */
export function blockerWords({ blocker, isExplicit, action }: Denied): string {
  if (!blocker) return "";
  if (isExplicit) {
    return `Your ${blocker} denies ${action} outright, and a denial wins over any permission. Whoever manages it has to change it first.`;
  }
  return `Your ${blocker} leaves ${action} out, so it has to allow it as well.`;
}

function policyOf(actions: string[], resource: string): string {
  const statement = { Effect: "Allow", Action: actions.length === 1 ? actions[0] : actions, Resource: resource };
  return JSON.stringify({ Version: "2012-10-17", Statement: [statement] }, null, 2);
}

/** The IAM policy that allows just what was refused. */
export function smallestPolicy(denied: Denied): string {
  return policyOf([denied.action], denied.resource);
}

/** The IAM policy for everything a service's pages read, with what was refused when that isn't one of those reads. */
export function servicePolicy(denied: Denied, permissions: string[]): string {
  return policyOf([...new Set([...permissions, denied.action])], "*");
}

/** A message for whoever manages the AWS account, with the policy in it. */
export function requestText(denied: Denied, policy: string): string {
  const account = denied.account ? ` in AWS account ${denied.account}` : "";
  const blocked = blockerWords(denied).replace(/^Your/, "The");
  const lines = [
    `Hi, could you add this IAM policy to ${denied.who || "my AWS role"}${account}?`,
    `AWS refuses ${denied.action} without it.${blocked ? ` ${blocked}` : ""}`,
  ];
  return `${lines.join(" ")}\n\n${policy}\n`;
}
