/**
 * What a finding offers besides its sentences, read from their parts (pure): the amount it puts on the problem,
 * the commands the page can run for it, and the AWS CLI commands to copy. Findings.tsx draws a report's findings
 * as callouts, or an overview's as a list of lines that open, from these.
 */

import type { Action, Finding, Part } from "./types";

/** How a findings block is laid out: a callout per finding, or a line per finding that opens to its detail. */
export type FindingsLayout = "callouts" | "list";

/** The words a CLI command is shortened to inside a sentence: the program, the service and the operation. */
const COMMAND_WORDS = 3;

/** A finding's level as the page draws it: a warning, or a note (anything else). */
export type FindingLevel = "warn" | "info";

export function findingLevel(finding: Finding): FindingLevel {
  return finding.level === "warn" ? "warn" : "info";
}

/** What a finding says: all that's needed to read the calls and amounts in it. */
export type Said = Pick<Finding, "headline" | "points">;

function allParts(finding: Said): Part[] {
  return [...finding.headline, ...finding.points.flat()];
}

/** The first amount of money the finding names ('$41.20/month'), what it costs; empty when it names none. */
export function findingImpact(finding: Finding): string {
  for (const part of allParts(finding)) {
    if ("money" in part) return part.money;
  }
  return "";
}

function callsOf(finding: Said): Action[] {
  const actions: Action[] = [];
  const seen = new Set<string>();
  for (const part of allParts(finding)) {
    if (!("call" in part) || seen.has(part.call)) continue;
    seen.add(part.call);
    actions.push(part.action);
  }
  return actions;
}

/** The calls the page can run for this finding, in the order the finding names them, each once. */
export function runnableCalls(finding: Finding, offered: Set<string>): Action[] {
  return callsOf(finding).filter(
    (action) => !action.cli && action.command !== undefined && offered.has(action.command),
  );
}

/** The AWS CLI commands the finding gives, each once, to show whole with a Copy button. */
export function cliCommands(finding: Said): Action[] {
  return callsOf(finding).filter((action) => action.cli);
}

/**
 * A CLI command as a sentence shows it once the whole command is drawn under the finding:
 * 'aws logs put-retention-policy …'. A command of no more than three words is shown as it is.
 */
export function shortCommand(call: string): string {
  const words = call.trim().split(/\s+/);
  if (words.length <= COMMAND_WORDS) return call;
  return `${words.slice(0, COMMAND_WORDS).join(" ")} …`;
}

/** Warnings first, then notes, each kind in the order the report gave them. */
export function warningsFirst(findings: Finding[]): Finding[] {
  const warnings = findings.filter((finding) => findingLevel(finding) === "warn");
  const notes = findings.filter((finding) => findingLevel(finding) !== "warn");
  return [...warnings, ...notes];
}

/** How many findings of each level there are. */
export function levelCounts(findings: Finding[]): Record<FindingLevel, number> {
  const counts: Record<FindingLevel, number> = { warn: 0, info: 0 };
  for (const finding of findings) counts[findingLevel(finding)] += 1;
  return counts;
}

/** The layout for a findings block: a list for an overview (a report about many resources), callouts otherwise. */
export function findingsLayout(isOverview: boolean): FindingsLayout {
  return isOverview ? "list" : "callouts";
}

/** A sentence's parts as plain text, each CLI command shortened: a finding's line in the list, which is a button. */
export function plainText(parts: Part[]): string {
  return parts
    .map((part) => {
      if ("call" in part) return part.action.cli ? shortCommand(part.call) : part.call;
      if ("money" in part) return part.money;
      return part.text;
    })
    .join("");
}

/**
 * Whether a command's report is about all of a service's resources: the service's overview command (its attention
 * check's, from the catalog), or any command called overview.
 */
export function isOverviewCommand(command: string, overview: string): boolean {
  return command === "overview" || (overview !== "" && command === overview);
}
