/**
 * Where the page is, kept in the address after #: `#/<service>/<command>?<name>=<text>&run=1` for a command, and
 * `#/<service>/@<kind>/<name>?tab=errors` for a thing's own page (a function's), so back, forward, reload and
 * bookmarks work. A command's name never starts with @.
 */

const PAGE_MARK = "@";

export interface Route {
  service: string;
  /** The command, or '@<kind>' for a thing's page ('@function'). */
  command: string;
  /** The thing a page is about ('orders-etl'); '' for a command. */
  name: string;
  args: Record<string, string>;
}

/** The route an address's hash names ('#/s3/ls?uri=s3://acme/' -> s3, ls, {uri}). */
export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [service = "", command = "", ...rest] = path.split("/").map(decodeURIComponent);
  const name = command.startsWith(PAGE_MARK) ? rest.join("/") : "";
  return { service, command, name, args: Object.fromEntries(new URLSearchParams(query)) };
}

/** The hash for a command with its form's texts, the empty ones left out. */
export function routeFor(service: string, command: string, args: Record<string, string> = {}): string {
  const filled = Object.entries(args).filter(([, value]) => value !== "");
  const query = new URLSearchParams(filled).toString();
  return `#/${encodeURIComponent(service)}/${encodeURIComponent(command)}${query ? `?${query}` : ""}`;
}

/** Whether a route is a thing's page ('#/lambda_functions/@function/orders-etl') rather than a command's. */
export function isPage(route: Route): boolean {
  return route.command.startsWith(PAGE_MARK) && route.name !== "";
}

/** The hash of a thing's page: its service, its kind ('function') and its name, with its tab and the like. */
export function pageRoute(service: string, kind: string, name: string, args: Record<string, string> = {}): string {
  const filled = Object.entries(args).filter(([, value]) => value !== "");
  const query = new URLSearchParams(filled).toString();
  const path = `${encodeURIComponent(service)}/${PAGE_MARK}${encodeURIComponent(kind)}/${encodeURIComponent(name)}`;
  return `#/${path}${query ? `?${query}` : ""}`;
}

function withoutRun(args: Record<string, string>): string {
  const kept = Object.entries(args).filter(([name, value]) => name !== "run" && value !== "");
  return JSON.stringify(kept.sort(([a], [b]) => a.localeCompare(b)));
}

/** Whether two addresses name the same command with the same arguments, however each is written (encoded, ordered). */
export function isSameRoute(first: string, second: string): boolean {
  const one = parseRoute(first);
  const other = parseRoute(second);
  const isSameCommand = one.service === other.service && one.command === other.command && one.name === other.name;
  return isSameCommand && withoutRun(one.args) === withoutRun(other.args);
}
