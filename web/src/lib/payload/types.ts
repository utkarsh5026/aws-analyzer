/**
 * What an item's value turned out to hold: a `Payload`, found by reading the value and never by its attribute's name.
 */

import type { XmlElement } from "./xml";

/** A value as JSON has it; a whole number too long for JavaScript is kept as its digits. */
export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };
export type PlainMap = { [key: string]: Plain };

export type PayloadKind =
  | "json"
  | "lines"
  | "xml"
  | "yaml"
  | "csv"
  | "jwt"
  | "image"
  | "trace"
  | "map"
  | "list"
  | "broken"
  | "deep"
  | "packed"
  | "guarded"
  | "binary"
  | "text";

/** What DynamoDB has that JSON hasn't: a set, sent as a sorted list, and bytes, sent as base64. */
export type Special = "set" | "binary" | "binary set";

export interface Payload {
  kind: PayloadKind;
  /** How it was unwrapped, outermost first: ['base64', 'gzip', 'JSON']. */
  steps: string[];
  /** The Python that gives the value, from the item: 'json.loads(item["payload"])'. */
  python: string;
  /** The text once unwrapped, as it was written. */
  text: string;
  /** What it says, when it has parts to show. */
  value?: Plain;
  /** The payloads found inside its values, by the path to each (`pathKey`). */
  inner: Map<string, Payload>;
  /** The values DynamoDB keeps as a set or as bytes, by path. */
  special?: Map<string, Special>;
  /** A YAML key that isn't text, as Python writes it, by the path to it. */
  pythonKeys?: Map<string, string>;
  /** Its size as stored and once opened, for one that was compressed. */
  grew?: { stored: number; opened: number };
  /** Keys written more than once in one map: only the last counts. */
  repeated?: string[];
  picture?: { source: string; format: string; size: number };
  xml?: XmlElement;
  /** Text sits between an XML element's children, which the value leaves out. */
  isMixed?: boolean;
  /** How many levels a text too deep to draw has. */
  levels?: number;
  /** Where a JSON text that can't be read goes wrong, and whether it only stops too early. */
  broken?: { line: number; isCut: boolean };
}

export const KIND_NAMES: Record<PayloadKind, string> = {
  json: "JSON",
  lines: "JSON Lines",
  xml: "XML",
  yaml: "YAML",
  csv: "CSV",
  jwt: "JWT",
  image: "Picture",
  trace: "Traceback",
  map: "Map",
  list: "List",
  broken: "Broken JSON",
  deep: "JSON, very deep",
  packed: "Compressed",
  guarded: "XML with entities",
  binary: "Bytes",
  text: "Text",
};

const PATH_SEPARATOR = "\u0000";

/** A path as one text, to look it up by. */
export function pathKey(path: string[]): string {
  return path.join(PATH_SEPARATOR);
}

export function pathOf(key: string): string[] {
  return key === "" ? [] : key.split(PATH_SEPARATOR);
}

export function isMap(value: Plain | undefined): value is PlainMap {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function hasParts(value: Plain | undefined): value is Plain[] | PlainMap {
  return value !== null && typeof value === "object";
}

export function isBlank(value: Plain | undefined): boolean {
  return value === null || value === undefined || value === "";
}

/** What a map itself has under a name: one with no 'constructor' of its own must not answer with JavaScript's. */
export function own<Held>(map: Record<string, Held>, name: string): Held | undefined {
  return Object.hasOwn(map, name) ? map[name] : undefined;
}

/** The value at a path, undefined where there's none. */
export function valueAt(value: Plain | undefined, path: string[]): Plain | undefined {
  let at = value;
  for (const key of path) {
    if (!hasParts(at)) return undefined;
    at = own(at as PlainMap, key);
  }
  return at;
}
