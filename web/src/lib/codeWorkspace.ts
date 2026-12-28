/**
 * The functions the full-window code editor has open and which of them each address option is about, the pure side of
 * reading several functions' code at once. A function's own page has one open; a second one takes them both to the code
 * editor's own page (`#/editor`), which is no function's, so its `name` is '' here. There `with=`
 * lists the functions open, `fn=` is the one whose file is in front, `besidefn=` the one whose file is beside it and
 * `symbolfn=` the one whose name is looked up, each left out when it's the page's own. A tab is '<function>/<path>': a function's name has no '/', so two
 * functions' lambda_function.py are two tabs. A state machine or a bucket is kept the same way, by a name that says which
 * it is (lib/editorThings.ts), so "function" here is anything that can be open.
 */

import type { PageFile } from "../api/code";
import { findFiles } from "./codeEditor";
import { thingName } from "./editorThings";
import { type Route, routeFor } from "./route";

export const MOST_FUNCTIONS = 12;
/** The first part of the code editor's own address. */
export const EDITOR_PAGE = "editor";
/** The name the editor goes by on its own page: no function's. */
export const NO_FUNCTION = "";

type Args = Record<string, string>;

/** The code editor's own page, with the functions and files its options name. */
export function workspaceRoute(args: Args = {}): string {
  return routeFor(EDITOR_PAGE, "", args).replace(/\/(?=\?|$)/, "");
}

/** Whether an address is the code editor's own page. */
export function isWorkspace(route: Route): boolean {
  return route.service === EDITOR_PAGE;
}

/** A file of one of the functions open. */
export interface OpenFile {
  of: string;
  file: string;
}

/** What `fn=` and the like hold for a function: '' for the page's own. */
export function functionOption(name: string, of: string): string {
  return of === name ? "" : of;
}

/** The function whose file is in front. */
export function shownFunction(name: string, args: Args): string {
  return args.fn || name || (functionsOpen(name, args)[0] ?? "");
}

/** The function whose file is beside it, '' when nothing is; with no file named, it's the one its handler is in. */
export function besideFunction(name: string, args: Args): string {
  if (args.besidefn) return args.besidefn;
  return args.beside ? name : "";
}

/** The functions open, the page's own first when it has one, each once: a link that names a file of another opens that one too. */
export function functionsOpen(name: string, args: Args): string[] {
  const listed = (args.with ?? "").split(",").map((each) => each.trim());
  const named = [args.fn, args.besidefn, args.symbolfn];
  const others = [...listed, ...named].filter((each): each is string => Boolean(each) && each !== name);
  return [name, ...new Set(others)].filter(Boolean).slice(0, MOST_FUNCTIONS);
}

function othersOpen(name: string, args: Args): string[] {
  return functionsOpen(name, args).filter((of) => of !== name);
}

/** What the address's with= becomes once `of` is open too. */
export function withFunction(name: string, args: Args, of: string): string {
  const others = othersOpen(name, args);
  return of === name || others.includes(of) ? others.join(",") : [...others, of].join(",");
}

/** The address's changes that close a function: its file in front or beside goes, the others stay. */
export function withoutFunction(name: string, args: Args, of: string): Args {
  const left = othersOpen(name, args).filter((each) => each !== of);
  const change: Args = { with: left.join(",") };
  if (shownFunction(name, args) === of) Object.assign(change, { fn: "", file: "", line: "" });
  if (args.besidefn === of) Object.assign(change, { besidefn: "", beside: "" });
  if (args.symbolfn === of) Object.assign(change, { symbolfn: "", symbol: "" });
  return change;
}

/** What a function's page shows in its editor, as the options of the code editor's own page. */
export function asWorkspace(name: string, args: Args): Args {
  const { tab, editor, ...kept } = args;
  const change: Args = { with: functionsOpen(name, args).join(","), fn: shownFunction(name, args) };
  const beside = besideFunction(name, args);
  if (beside) change.besidefn = beside;
  if (args.symbol) change.symbolfn = args.symbolfn || name;
  return { ...kept, ...change };
}

/**
 * The code editor's options once what `incoming` names is open in it too, with its file in front. Past MOST_FUNCTIONS
 * the ones opened first make room.
 */
export function joinWorkspace(before: Args, incoming: Args): Args {
  const added = functionsOpen(NO_FUNCTION, incoming);
  const already = functionsOpen(NO_FUNCTION, before);
  const every = [...already, ...added.filter((of) => !already.includes(of))];
  const leaving = every.filter((of) => !added.includes(of)).slice(0, Math.max(0, every.length - MOST_FUNCTIONS));
  const open = every.filter((of) => !leaving.includes(of)).join(",");
  if (!incoming.fn) return { ...before, with: open };
  const { symbol, symbolfn, line, file, ...rest } = before;
  const isBesideKept = !rest.besidefn || open.split(",").includes(rest.besidefn);
  return { ...rest, ...(isBesideKept ? {} : { beside: "", besidefn: "" }), ...incoming, with: open };
}

/** The tabs kept that are still of a function open. */
export function tabsOfOpen(tabs: string[], open: string[]): string[] {
  return tabs.filter((tab) => open.includes(readTab(tab).of));
}

/** A tab's key, '' for a file that isn't known yet. */
export function tabKey({ of, file }: OpenFile): string {
  return file ? `${of}/${file}` : "";
}

/** The function and file a tab's key names. */
export function readTab(key: string): OpenFile {
  const at = key.indexOf("/");
  return { of: key.slice(0, at), file: key.slice(at + 1) };
}

/** What a thing open is called on screen: its name, also when it's a function kept by its ARN (one of another region). */
export function functionLabel(of: string): string {
  return functionAsked(thingName(of));
}

/** A file a Go to box finds, and the function it's in. */
export interface FoundFile extends PageFile {
  of: string;
}

/** The files of several functions that a Go to box's text finds, best first; of equal ones, `first`'s before others. */
export function findEverywhere(packages: Map<string, PageFile[]>, query: string, first: string): FoundFile[] {
  const inOrder = [...packages].sort(([one], [other]) => Number(other === first) - Number(one === first));
  return findFiles(
    inOrder.flatMap(([of, files]) => files.map((file) => ({ ...file, of }))),
    query,
  );
}

const PASTED = /(?:function:|functions\/)([\w-]+)/;

/** What to look for from what's typed or pasted: the function's name in an ARN or a console link, else the text. */
export function functionAsked(text: string): string {
  return PASTED.exec(text)?.[1] ?? text.trim();
}

function sharedWords(one: string, other: string): number {
  const words = one.toLowerCase().split(/[-_]/);
  const others = other.toLowerCase().split(/[-_]/);
  const differs = words.findIndex((word, at) => word !== others[at]);
  return differs < 0 ? words.length : differs;
}

/** Functions with those whose names start as `name` does first ('orders-etl', then 'orders-api'): likely one app's. */
export function relatedFirst<T extends { name: string }>(functions: T[], name: string): T[] {
  return [...functions].sort((one, other) => sharedWords(other.name, name) - sharedWords(one.name, name));
}
