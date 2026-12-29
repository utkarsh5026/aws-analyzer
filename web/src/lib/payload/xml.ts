/**
 * A small strict XML reader: elements, attributes with their namespaces, text, CDATA and comments, or null for a text that
 * isn't well formed. It never follows an entity a document defines (a few lines of them can unfold into gigabytes), so
 * it's only given documents that define none.
 */

import type { Piece } from "../codeTree";
import type { Plain } from "./types";

export interface XmlAttribute {
  name: string;
  /** The name as Python's ElementTree has it: '{urn:x}type' for one in a namespace. */
  python: string;
  value: string;
}

export interface XmlElement {
  /** Its name without its prefix. */
  name: string;
  attributes: XmlAttribute[];
  children: XmlElement[];
  /** The text before its first child. */
  text: string;
  /** Whether text follows a child. */
  hasTail: boolean;
}

type Namespaces = Record<string, string>;

const NAME = "[A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?";
const MARKUP = new RegExp(
  [
    "<!--[\\s\\S]*?-->",
    "<\\?[\\s\\S]*?\\?>",
    "<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>",
    "<!DOCTYPE[^>[]*>",
    `</(${NAME})\\s*>`,
    `<(${NAME})((?:\\s+${NAME}\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>`,
    "([^<]+)",
  ].join("|"),
  "y",
);
const ATTRIBUTE = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "g");
const ENTITY = /&(#x[\da-fA-F]+|#\d+|\w+);/g;
const BARE_AMPERSAND = /&(?!(#x[\da-fA-F]+|#\d+|lt|gt|amp|quot|apos);)/;
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const LARGEST_CODE_POINT = 0x10ffff;

class NotXml extends Error {}

function unescaped(text: string): string {
  if (BARE_AMPERSAND.test(text)) throw new NotXml();
  return text.replace(ENTITY, (_, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name] as string;
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    if (code > LARGEST_CODE_POINT) throw new NotXml();
    return String.fromCodePoint(code);
  });
}

function splitName(name: string): [string, string] {
  const at = name.indexOf(":");
  return at < 0 ? ["", name] : [name.slice(0, at), name.slice(at + 1)];
}

function namespaceOf(prefix: string, namespaces: Namespaces): string {
  const uri = prefix === "xml" ? XML_NAMESPACE : namespaces[prefix];
  if (uri === undefined) throw new NotXml();
  return uri;
}

function attributesOf(written: string, outer: Namespaces): [XmlAttribute[], Namespaces] {
  const pairs = [...written.matchAll(ATTRIBUTE)].map(
    ([, name = "", double, single]) => [name, unescaped(double ?? single ?? "")] as const,
  );
  if (new Set(pairs.map(([name]) => name)).size !== pairs.length) throw new NotXml();
  const namespaces = { ...outer };
  for (const [name, value] of pairs) if (name.startsWith("xmlns:")) namespaces[name.slice("xmlns:".length)] = value;
  const attributes = pairs
    .filter(([name]) => name !== "xmlns" && !name.startsWith("xmlns:"))
    .map(([name, value]) => {
      const [prefix, local] = splitName(name);
      return { name, value, python: prefix ? `{${namespaceOf(prefix, namespaces)}}${local}` : local };
    });
  return [attributes, namespaces];
}

interface OpenElement {
  element: XmlElement;
  written: string;
  namespaces: Namespaces;
}

/** Reads a document piece by piece, holding the elements still open. */
class XmlReader {
  root: XmlElement | null = null;
  deepest = 0;
  private open: OpenElement[] = [];

  read(text: string): XmlElement {
    MARKUP.lastIndex = 0;
    let at = 0;
    while (at < text.length) {
      MARKUP.lastIndex = at;
      const found = MARKUP.exec(text);
      if (!found?.[0]) throw new NotXml();
      this.take(found);
      at += found[0].length;
    }
    if (!this.root || this.open.length) throw new NotXml();
    return this.root;
  }

  private take([, cdata, closed, opened, attributes = "", selfClosed, words]: RegExpExecArray): void {
    if (cdata !== undefined) this.addText(cdata);
    else if (words !== undefined) this.addText(unescaped(words));
    else if (closed) this.close(closed);
    else if (opened) this.start(opened, attributes, Boolean(selfClosed));
  }

  private start(written: string, attributesWritten: string, isWhole: boolean): void {
    const parent = this.open.at(-1);
    if (!parent && this.root) throw new NotXml();
    const [attributes, namespaces] = attributesOf(attributesWritten, parent?.namespaces ?? {});
    const [prefix, name] = splitName(written);
    if (prefix) namespaceOf(prefix, namespaces);
    const element: XmlElement = { name, attributes, children: [], text: "", hasTail: false };
    if (parent) parent.element.children.push(element);
    else this.root = element;
    this.deepest = Math.max(this.deepest, this.open.length + 1);
    if (!isWhole) this.open.push({ element, written, namespaces });
  }

  private close(written: string): void {
    if (this.open.pop()?.written !== written) throw new NotXml();
  }

  private addText(text: string): void {
    const element = this.open.at(-1)?.element;
    if (!element) {
      if (text.trim()) throw new NotXml();
      return;
    }
    if (!element.children.length) element.text += text;
    else if (text.trim()) element.hasTail = true;
  }
}

/** The document a text is, with how deep it goes; null when it isn't well-formed XML. */
export function parseXml(text: string): { root: XmlElement; deepest: number } | null {
  try {
    const reader = new XmlReader();
    return { root: reader.read(text), deepest: reader.deepest };
  } catch (problem) {
    if (problem instanceof NotXml) return null;
    throw problem;
  }
}

export const ATTRIBUTE_MARK = "@";
export const TEXT_KEY = "#text";

/** An element as a value: its text alone, or a map of its attributes ('@id'), text and children, those that share a name as a list. */
export function xmlValue(element: XmlElement): Plain {
  const { attributes, children } = element;
  if (!attributes.length && !children.length) return element.text;
  const byName = new Map<string, Plain[]>();
  for (const child of children) byName.set(child.name, [...(byName.get(child.name) ?? []), xmlValue(child)]);
  return Object.fromEntries([
    ...attributes.map(({ name, value }) => [`${ATTRIBUTE_MARK}${name}`, value] as const),
    ...(element.text.trim() ? [[TEXT_KEY, element.text] as const] : []),
    ...[...byName].map(([name, values]) => [name, values.length === 1 ? (values[0] as Plain) : values] as const),
  ]);
}

export function isMixed(element: XmlElement): boolean {
  return element.hasTail || element.children.some(isMixed);
}

/** A document with each element on a line of its own, indented by how deep it is; its text isn't touched. */
export function layOutXml(text: string): string {
  let depth = 0;
  return text
    .trim()
    .replace(/>\s*</g, ">\n<")
    .split("\n")
    .map((line) => {
      if (line.startsWith("</")) depth--;
      const indented = "  ".repeat(Math.max(depth, 0)) + line;
      const opensOne = /^<[^?!/]/.test(line) && !line.endsWith("/>") && !line.includes("</");
      if (opensOne) depth++;
      return indented;
    })
    .join("\n");
}

const COLOURS = /(<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>)|(<\/?[\w:.-]+|\/?>)|([\w:.-]+)(?==["'])|("[^"]*"|'[^']*')/g;
const STYLES = ["tok-comment", "tok-function", "tok-propertyName", "tok-string"];

/** XML's lines in the colours code has: Lezer's parsers here have none for it. */
export function xmlPieces(text: string): Piece[][] {
  return text.split("\n").map((line) => {
    const pieces: Piece[] = [];
    let at = 0;
    for (const found of line.matchAll(COLOURS)) {
      if (found.index > at) pieces.push({ text: line.slice(at, found.index), style: "" });
      const style = STYLES[found.slice(1).findIndex((group) => group !== undefined)] ?? "";
      pieces.push({ text: found[0], style });
      at = found.index + found[0].length;
    }
    if (at < line.length) pieces.push({ text: line.slice(at), style: "" });
    return pieces;
  });
}
