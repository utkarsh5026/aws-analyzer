/**
 * The Python that reaches a value inside a payload, the way it was unwrapped:
 * `json.loads(item["payload"])["order"]["lines"][0]["sku"]`.
 */

import { hasParts, type Payload, type Plain, type PlainMap, pathKey } from "./types";
import { ATTRIBUTE_MARK, TEXT_KEY, type XmlElement } from "./xml";

const JWT_HEADER = "header";
const DECODE = /^jwt\.decode\((.*), options=\{.*\}\)$/;
const MODULES: [string, RegExp][] = [
  ["base64", /\bbase64\./],
  ["csv", /\bcsv\./],
  ["gzip", /\bgzip\./],
  ["io", /\bio\./],
  ["json", /\bjson\./],
  ["zlib", /\bzlib\./],
  ["jwt", /\bjwt\./],
  ["yaml", /\byaml\./],
  ["xml.etree.ElementTree as ET", /\bET\./],
];

/** A text as Python writes it. */
export function quoted(text: string): string {
  return JSON.stringify(text);
}

/** Wraps what gives a value DynamoDB keeps as a set or as bytes, so it reads as the page shows it. */
function asShown(python: string, payload: Payload, path: string[]): string {
  const special = payload.special?.get(pathKey(path));
  if (special === "set") return `sorted(${python})`;
  if (special === "binary set") return `sorted((each.value for each in ${python}), key=base64.b64encode)`;
  return special === "binary" ? `${python}.value` : python;
}

function xmlPython(payload: Payload, path: string[]): string {
  let element = payload.xml as XmlElement;
  let python = payload.python;
  let named: XmlElement[] = [];
  let name = "";
  for (const key of path.slice(1)) {
    const attribute = element.attributes.find((each) => `${ATTRIBUTE_MARK}${each.name}` === key);
    if (named.length > 1) {
      python += `.findall(${quoted(`{*}${name}`)})[${key}]`;
      element = named[Number(key)] as XmlElement;
      named = [];
    } else if (attribute) return `${python}.get(${quoted(attribute.python)})`;
    else if (key === TEXT_KEY) return `${python}.text`;
    else {
      name = key;
      named = element.children.filter((each) => each.name === key);
      if (named.length > 1) continue;
      python += `.find(${quoted(`{*}${name}`)})`;
      element = named[0] as XmlElement;
    }
  }
  if (named.length > 1) return `${python}.findall(${quoted(`{*}${name}`)})`;
  const isText = path.length > 0 && !element.children.length && !element.attributes.length;
  return isText ? `${python}.text` : python;
}

function stepsPython(payload: Payload, start: string, path: string[]): string {
  let python = asShown(start, payload, []);
  let at = payload.value as Plain;
  path.forEach((key, place) => {
    const inside = path.slice(0, place + 1);
    const written = Array.isArray(at) ? key : (payload.pythonKeys?.get(pathKey(inside)) ?? quoted(key));
    python = asShown(`${python}[${written}]`, payload, inside);
    at = hasParts(at) ? ((at as PlainMap)[key] as Plain) : null;
  });
  return python;
}

/** The Python that gives the value at a path of a payload. */
export function pythonFor(payload: Payload, path: string[]): string {
  if (payload.xml) return xmlPython(payload, path);
  if (payload.kind !== "jwt") return stepsPython(payload, payload.python, path);
  const [part, ...rest] = path;
  const start = part === JWT_HEADER ? payload.python.replace(DECODE, "jwt.get_unverified_header($1)") : payload.python;
  return stepsPython({ ...payload, value: (payload.value as PlainMap)[part ?? ""] ?? null }, start, rest);
}

/** The code with the imports it needs above it, ready to paste in a cell. */
export function withImports(python: string): string {
  const imports = MODULES.filter(([, used]) => used.test(python)).map(([module]) => `import ${module}`);
  return imports.length ? `${imports.join("\n")}\n\n${python}` : python;
}
