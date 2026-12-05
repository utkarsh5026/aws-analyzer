/**
 * The agent's commands on the page, the pure side: which run on a service, the address that runs one in the agent's
 * tab (#/agent?command=slow&service=lambda_functions&target=orders-etl) and what that address asks for, the thing a
 * page is about, and the question box's list after a / (the commands whose names start with what's typed first).
 */

import type { AgentCommandInfo, CommandScope } from "../api/agent";
import type { Route } from "./route";

const AGENT_ROUTE = "#/agent";
const MENU_MOST = 8;
const SLASH = "/";
const TYPED_NAME = /^\/([a-z0-9-]*)$/;

/** The kind of thing each page of a thing is about, by its address's @kind, and the service it belongs to. */
const PAGE_KINDS: Record<string, string> = {
  "@function": "lambda_functions",
  "@bucket": "s3",
  "@kb": "bedrock_kb",
};

/** The commands that run on a service (a catalog key), the shared ones first, as the server lists them. */
export function commandsFor(commands: AgentCommandInfo[], service: string): AgentCommandInfo[] {
  return commands.filter((command) => command.services.includes(service));
}

/** The thing a route's page is about, when it's a thing's page with commands ('orders-etl' on a function's). */
export function pageTarget(route: Route): string {
  const service = PAGE_KINDS[route.command];
  return service === route.service ? route.name : "";
}

/** The address that runs a command in the agent's tab, on a service and, when it takes one, a thing. */
export function commandRoute(command: AgentCommandInfo, service: string, target = ""): string {
  const args = new URLSearchParams({ command: command.name });
  if (service) args.set("service", service);
  if (target && command.target) args.set("target", target);
  return `${AGENT_ROUTE}?${args.toString()}`;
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
