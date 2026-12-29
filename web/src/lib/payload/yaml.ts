/**
 * YAML as Python's `yaml.safe_load` reads it (YAML 1.1, so `yes` is true), by the `yaml` package, which is loaded only when
 * a value looks like YAML. Dates stay as they're written, and a key that isn't text keeps how Python writes it.
 */

import { parseAllDocuments, type Tags } from "yaml";
import { type Plain, pathKey } from "./types";

const TIMESTAMP = "tag:yaml.org,2002:timestamp";

export interface YamlValue {
  value: Plain;
  isMany: boolean;
  pythonKeys: Map<string, string>;
}

function pythonLiteral(key: unknown): string {
  if (key === null) return "None";
  if (typeof key === "boolean") return key ? "True" : "False";
  return String(key);
}

function plainOf(value: unknown, path: string[], pythonKeys: Map<string, string>): Plain {
  if (value === undefined || value === null) return null;
  if (typeof value === "bigint") return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (value instanceof Uint8Array) return btoa(String.fromCharCode(...value));
  if (value instanceof Set) return Object.fromEntries([...value].map((each) => [String(each), null]));
  if (Array.isArray(value)) return value.map((each, at) => plainOf(each, [...path, String(at)], pythonKeys));
  if (!(value instanceof Map)) return value as Plain;
  return Object.fromEntries(
    [...value].map(([key, each]) => {
      const name = String(key);
      const inside = [...path, name];
      if (typeof key !== "string") pythonKeys.set(pathKey(inside), pythonLiteral(key));
      return [name, plainOf(each, inside, pythonKeys)];
    }),
  );
}

/** The value a YAML text holds, a list of them when it's several documents; null when it can't be read. */
export function parseYaml(text: string): YamlValue | null {
  const withoutDates = (tags: Tags) =>
    tags.filter((tag) => tag !== "timestamp" && (typeof tag === "string" || tag.tag !== TIMESTAMP));
  try {
    const documents = parseAllDocuments(text, { version: "1.1", intAsBigInt: true, customTags: withoutDates });
    if (!("length" in documents) || !documents.length || documents.some((each) => each.errors.length)) return null;
    const isMany = documents.length > 1;
    const values = documents.map((each) => each.toJS({ mapAsMap: true }) as unknown);
    const pythonKeys = new Map<string, string>();
    return { value: plainOf(isMany ? values : values[0], [], pythonKeys), isMany, pythonKeys };
  } catch {
    return null;
  }
}
