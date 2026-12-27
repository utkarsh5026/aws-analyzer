/**
 * An investigation's chain laid out for its map (ui/investigate/CaseMap.tsx): its steps in columns, each to the right
 * of everything that leads to it, and the wires between them. The links come from a model, so a loop in them is cut
 * rather than followed, and steps with no links at all still read from cause to effect.
 */

import type { AgentCase, CaseStep } from "../api/agent";
import type { ConnectionWire } from "../api/connections";

const ORDER: Record<CaseStep["role"], number> = { cause: 0, step: 1, effect: 2, aside: 1 };

type Links = AgentCase["links"];

/** How many links are on the longest way to a step, a step already on the way (a loop) counting for nothing. */
function depthOf(id: string, links: Links, onTheWay: Set<string>): number {
  if (onTheWay.has(id)) return -1;
  const further = new Set(onTheWay).add(id);
  const before = links.filter((link) => link.to === id).map((link) => depthOf(link.from, links, further) + 1);
  return Math.max(0, ...before);
}

/** The steps in columns, from what started it to what the user sees; no column is empty. */
export function caseColumns(found: Pick<AgentCase, "steps" | "links">): CaseStep[][] {
  const columns = new Map<number, CaseStep[]>();
  for (const step of found.steps) {
    const depth = found.links.length ? depthOf(step.id, found.links, new Set()) : ORDER[step.role];
    columns.set(depth, [...(columns.get(depth) ?? []), step]);
  }
  return [...columns.entries()].sort(([one], [other]) => one - other).map(([, steps]) => steps);
}

/** A wire per link: dashed when either end is a guess, red on the way from a cause that's shown. */
export function caseWires(found: Pick<AgentCase, "steps" | "links">): ConnectionWire[] {
  const steps = new Map(found.steps.map((step) => [step.id, step]));
  return found.links.map((link) => {
    const ends = [steps.get(link.from), steps.get(link.to)];
    const isGuess = ends.some((step) => step?.is_guess);
    return { start: link.from, end: link.to, tone: isGuess ? "warn" : "bad", is_inside: false };
  });
}

/** The changed lines of a fix, the ones that go and the ones that come. */
export function changedLines(before: string, after: string): { sign: "-" | "+"; text: string }[] {
  const lines = (text: string, sign: "-" | "+") => (text ? text.split("\n").map((line) => ({ sign, text: line })) : []);
  return [...lines(before, "-"), ...lines(after, "+")];
}
