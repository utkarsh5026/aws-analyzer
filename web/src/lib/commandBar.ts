/**
 * The command bar's choices (ui/CommandPage.tsx): which of a command's parameters sit in the bar and which fold under
 * Options, what the folded Options button says, and which of a service's commands its switcher lists for what's typed.
 */

import type { Command, Parameter } from "../api/types";
import { pythonArgument } from "./call";

/** At most this many parameters sit in the bar itself; the rest fold under Options. */
export const MOST_IN_BAR = 3;

/** At most this many options are named on the folded Options button. */
const MOST_NAMED = 2;

/** A parameter written before the signature's bare *, or one the command can't run without: what the call is about. */
function isMain(parameter: Parameter): boolean {
  return parameter.required || parameter.positional;
}

/**
 * A command's parameters split into the bar's (the main ones, at most MOST_IN_BAR) and the options folded under it,
 * leaving out the one a list's filter box stands in for (its match=).
 */
export function splitParameters(command: Command): { inBar: Parameter[]; options: Parameter[] } {
  const inBar: Parameter[] = [];
  const options: Parameter[] = [];
  for (const parameter of command.parameters) {
    if (parameter.name === command.filter) continue;
    const fits = isMain(parameter) && inBar.length < MOST_IN_BAR;
    (fits ? inBar : options).push(parameter);
  }
  return { inBar, options };
}

/**
 * What the folded Options button says: the options that are set, as the call writes them ('since=\'7d\''), and how
 * many others there are, or just how many options there are when none is set.
 */
export function optionsLabel(options: Parameter[], values: Record<string, string>): string {
  const named: string[] = [];
  for (const parameter of options) {
    const text = (values[parameter.name] ?? "").trim();
    if (text && named.length < MOST_NAMED) named.push(`${parameter.name}=${pythonArgument(text, parameter)}`);
  }
  const others = options.length - named.length;
  if (!named.length) return `${options.length} ${options.length === 1 ? "option" : "options"}`;
  return others ? `${named.join(", ")} +${others}` : named.join(", ");
}

function holdsEvery(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/**
 * The commands whose title, name or description holds every word typed: the ones whose title or name holds them
 * first, then the ones only their description does, each in their own order.
 */
export function matchingCommands(commands: Command[], typed: string): Command[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  const byName = commands.filter((command) => holdsEvery(`${command.title} ${command.name}`, words));
  const byAbout = commands.filter(
    (command) => !byName.includes(command) && holdsEvery(`${command.title} ${command.name} ${command.about}`, words),
  );
  return [...byName, ...byAbout];
}
