/**
 * The functions the full-window code editor has open and which of them each address option is about, the pure side of
 * reading several functions' code at once. The page is one function's; `with=` lists the others open beside it, `fn=`
 * is the one whose file is in front, `besidefn=` the one whose file is beside it and `symbolfn=` the one whose name is
 * looked up, each left out when it's the page's own. A tab is '<function>/<path>': a function's name has no '/', so two
 * functions' lambda_function.py are two tabs.
 */

import type { PageFile } from "../api/code";
import { findFiles } from "./codeEditor";

export const MOST_FUNCTIONS = 8;

type Args = Record<string, string>;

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
  return args.fn || name;
}

/** The function whose file is beside it, '' when nothing is; with no file named, it's the one its handler is in. */
export function besideFunction(name: string, args: Args): string {
  if (args.besidefn) return args.besidefn;
  return args.beside ? name : "";
}

/** The functions open, the page's own first, each once: a link that names a file of another opens that one too. */
export function functionsOpen(name: string, args: Args): string[] {
  const listed = (args.with ?? "").split(",").map((each) => each.trim());
  const named = [args.fn, args.besidefn, args.symbolfn];
  const others = [...listed, ...named].filter((each): each is string => Boolean(each) && each !== name);
  return [name, ...new Set(others)].slice(0, MOST_FUNCTIONS);
}

/** What the address's with= becomes once `of` is open too. */
export function withFunction(name: string, args: Args, of: string): string {
  const others = functionsOpen(name, args).slice(1);
  return of === name || others.includes(of) ? others.join(",") : [...others, of].join(",");
}

/** The address's changes that close a function: its file in front or beside goes, the others stay. */
export function withoutFunction(name: string, args: Args, of: string): Args {
  const left = functionsOpen(name, args).slice(1);
  const change: Args = { with: left.filter((each) => each !== of).join(",") };
  if (args.fn === of) Object.assign(change, { fn: "", file: "", line: "" });
  if (args.besidefn === of) Object.assign(change, { besidefn: "", beside: "" });
  if (args.symbolfn === of) Object.assign(change, { symbolfn: "", symbol: "" });
  return change;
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

/** The tabs without a function's. */
export function withoutTabsOf(tabs: string[], of: string): string[] {
  return tabs.filter((tab) => readTab(tab).of !== of);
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
