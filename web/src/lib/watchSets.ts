/**
 * Saved sets of watched things in words, as plain data: what a set holds, what opening another would lose, and which
 * things a state machine calls can be watched with it.
 */

import type { MachineCallee } from "../api/stepfunctions";
import type { Wall, WatchedKind, WatchSet } from "../api/watch";
import { calleeLink } from "./callees";
import type { DayWindow } from "./dayWindow";
import { parseRoute } from "./route";
import { thingOf, type Watchable } from "./watch";

const NAMED_AT_MOST = 3;

/** Names in a line: 'etl, orders and report-api', the rest counted when there are many: 'a, b, c and 4 more'. */
export function namesInWords(names: string[]): string {
  if (names.length === 1) return names[0] ?? "";
  if (names.length <= NAMED_AT_MOST) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, NAMED_AT_MOST).join(", ")} and ${names.length - NAMED_AT_MOST} more`;
}

/** The set that's open, null when none is. */
export function openSetOf(wall: Wall | null): WatchSet | null {
  return wall?.sets.find((each) => each.is_open) ?? null;
}

/** The set a typed name would replace, however its capitals and spaces are written. */
export function setNamed(sets: WatchSet[], typed: string): WatchSet | undefined {
  const plain = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  return sets.find((each) => plain(each.name) === plain(typed));
}

/** What leaves the wall for good when another set is opened: '' when everything on it is in a set. */
export function lossWords(unsaved: string[]): string {
  if (!unsaved.length) return "";
  const verb = unsaved.length === 1 ? "isn't" : "aren't";
  return `${namesInWords(unsaved)} ${verb} in a set, so opening this one drops ${unsaved.length === 1 ? "it" : "them"}.`;
}

/** The things a state machine calls that can be watched, once each; found by the page each one opens. */
export function watchableCallees(callees: MachineCallee[], kinds: WatchedKind[], days: DayWindow): Watchable[] {
  const found = new Map<string, Watchable>();
  for (const { callee } of callees) {
    const link = calleeLink(callee, days);
    const thing = link && !link.isConsole ? thingOf(parseRoute(link.href), kinds) : null;
    if (thing) found.set(`${thing.kind} ${thing.name}`, thing);
  }
  return [...found.values()];
}
