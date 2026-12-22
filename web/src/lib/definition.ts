/**
 * A state machine's Definition tab: which state a line of its Amazon States Language belongs to, the states a search
 * keeps, one state's own text to copy, and the lines worth a look, marked beside the text.
 */

import type { LineMark } from "../api/code";
import type { StateLine } from "../api/stepfunctions";

const RISKY = "warn";
const WHERE_FIXED = "What to do about it is on the Overview, under Fix first.";

/** The states that have lines in the definition, in the order they're written, a Map's own right after it. */
export function writtenStates(states: StateLine[]): StateLine[] {
  return states.filter((state) => state.first_line > 0).sort((one, other) => one.first_line - other.first_line);
}

/** The innermost state a line is in, undefined for a line of the workflow's own. */
export function stateAtLine(states: StateLine[], line: number): StateLine | undefined {
  return writtenStates(states)
    .filter((state) => state.first_line <= line && line <= state.last_line)
    .at(-1);
}

/** The states with every word of `text` in their name, kind or what they call; all of them for an empty search. */
export function matchingStates(states: StateLine[], text: string): StateLine[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return states.filter((state) => {
    const about = [state.name, state.kind, state.does, ...state.calls.map((callee) => callee.name)];
    const searched = about.join(" ").toLowerCase();
    return words.every((word) => searched.includes(word));
  });
}

/** One state's own lines of the definition as JSON to paste: its margin and the comma after it taken off. */
export function stateText(definition: string, state: StateLine): string {
  const lines = definition.split("\n").slice(state.first_line - 1, state.last_line);
  const margin = (lines[0]?.length ?? 0) - (lines[0]?.trimStart().length ?? 0);
  return lines
    .map((line) => line.slice(margin))
    .join("\n")
    .replace(/,$/, "");
}

/** A mark on the first line of each state whose definition risks something, with why. */
export function riskMarks(states: StateLine[]): LineMark[] {
  return writtenStates(states)
    .filter((state) => state.tone === RISKY)
    .map((state) => ({
      file: "",
      line: state.first_line,
      kind: "warn",
      label: state.why.charAt(0).toUpperCase() + state.why.slice(1),
      detail: state.limits.join(" ") || WHERE_FIXED,
    }));
}
