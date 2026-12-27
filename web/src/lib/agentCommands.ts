/**
 * The agent's commands on the page, the pure side: which run on a service, the address that runs one in the agent's
 * tab (#/agent?command=slow&service=lambda_functions&target=orders-etl) and what that address asks for, and the
 * question box's list after a / (the commands whose names start with what's typed first).
 */

import type { AgentCommandInfo, CommandScope } from "../api/agent";

const AGENT_ROUTE = "#/agent";
const MENU_MOST = 8;
const SLASH = "/";
const TYPED_NAME = /^\/([a-z0-9-]*)$/;

/** The commands that run on a service (a catalog key), the shared ones first, as the server lists them. */
export function commandsFor(commands: AgentCommandInfo[], service: string): AgentCommandInfo[] {
  return commands.filter((command) => command.services.includes(service));
}

/** The command that turns what was found into a page (built_in_commands/global/artifact.md). */
export const ARTIFACT_COMMAND = "artifact";

/** The commands to start from: every one but /artifact, which needs an answer to work on. */
export function startingCommands(commands: AgentCommandInfo[]): AgentCommandInfo[] {
  return commands.filter((command) => command.name !== ARTIFACT_COMMAND);
}

/** The address that runs one of the agent's built-in commands on a thing: agentAbout("explain-code", LAMBDA, name). */
export function agentAbout(command: string, service: string, target: string): string {
  const args = new URLSearchParams({ command, service, target });
  return `${AGENT_ROUTE}?${args.toString()}`;
}

/** What a command's address asks the agent's tab: the command as typed, its scope, and whether it can run now. */
export interface CommandAsked {
  text: string;
  scope: CommandScope;
  /** False when it needs a thing and has none: the box gets the command, for the name to be typed after it. */
  runNow: boolean;
}

/** What an address's arguments ask for (null when they name no command). */
export function commandAsked(args: Record<string, string>, commands: AgentCommandInfo[]): CommandAsked | null {
  const name = args.command ?? "";
  if (!name) return null;
  const command = commands.find((each) => each.name === name);
  const scope = { service: args.service ?? "", target: args.target ?? "" };
  const needsTarget = command?.target === "required" && !scope.target;
  return { text: `${SLASH}${name}`, scope, runNow: Boolean(command) && !needsTarget };
}

/** How a command is typed where it runs: '/health [bucket]', or with no service '/health [function]'. */
export function commandUsage(command: AgentCommandInfo, service: string): string {
  return command.usage[service] ?? command.everywhere;
}

/** The name being typed when the box holds only a / and the start of a name ('sl' for '/sl'), else null. */
export function typedName(text: string): string | null {
  const match = TYPED_NAME.exec(text);
  return match ? (match[1] ?? "") : null;
}

/**
 * The commands the / list offers for what's typed: names starting with it first, then names holding it, then titles
 * holding it; the ones that run on the scope's service before the others. At most MENU_MOST.
 */
export function slashMatches(text: string, commands: AgentCommandInfo[], service = ""): AgentCommandInfo[] {
  const name = typedName(text);
  if (name === null) return [];
  const rank = (command: AgentCommandInfo): number => {
    const onService = !service || command.services.includes(service) ? 0 : 3;
    if (command.name.startsWith(name)) return onService;
    if (command.name.includes(name)) return onService + 1;
    if (command.title.toLowerCase().includes(name)) return onService + 2;
    return -1;
  };
  const ranked = commands.map((command, order) => ({ command, order, place: rank(command) }));
  return ranked
    .filter((each) => each.place >= 0)
    .sort((one, other) => one.place - other.place || one.order - other.order)
    .slice(0, MENU_MOST)
    .map((each) => each.command);
}

/** The command a box's text names ('/slow orders-etl' -> slow), when it's one the agent has. */
export function namedCommand(text: string, commands: AgentCommandInfo[]): AgentCommandInfo | undefined {
  if (!text.startsWith(SLASH)) return undefined;
  const name = text.slice(SLASH.length).split(/\s/, 1)[0]?.toLowerCase() ?? "";
  return commands.find((command) => command.name === name);
}

/** The box's text once a command is picked from the list: its name and a space, for a thing or words after it. */
export function completed(command: AgentCommandInfo): string {
  return `${SLASH}${command.name} `;
}

/** Whether the box's text is a command (and so goes with the page's scope). */
export function isCommandText(text: string): boolean {
  return text.trim().startsWith(SLASH);
}
