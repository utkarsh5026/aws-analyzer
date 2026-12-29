/**
 * What a value holds, found by reading it: the strictest formats are tried first, and one counts only when the whole value
 * parses, so a sentence that starts with a brace stays a sentence. What's inside is read again after each layer is taken
 * off (base64, then gzip, then JSON), and so is every text inside it that may hold more. Nothing is opened past a limit: a
 * JSON text's depth is counted before it's parsed, a compressed one stops at `openedMost`, and XML that defines entities
 * is never read.
 */

import { parseCsv } from "./csv";
import { brokenLine, jsonDepth, layOutJson, parseJson, repeatedKeys } from "./json";
import { pythonFor } from "./python";
import {
  hasParts,
  isMap,
  KIND_NAMES,
  type Payload,
  type PayloadKind,
  type Plain,
  pathKey,
  type Special,
} from "./types";
import { isMixed, layOutXml, parseXml, xmlValue } from "./xml";

const MEBIBYTE = 1024 * 1024;
export const DEEPEST = 60;
export const OPENED_MOST = 8 * MEBIBYTE;
const REPEATS_MOST_CHARS = 500_000;
const LAYERS_MOST = 12;
const INNER_MOST = 5_000;
const SHORTEST_HOLDER = 20;
const SHORTEST_BASE64 = 24;
const HEAD_BYTES = 4_000;

const JWT = /^(eyJ[\w-]+)\.(eyJ[\w-]+)\.[\w-]*$/;
const TRACEBACK = /^Traceback \(most recent call last\):?$/m;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const DATA_ADDRESS = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/;
const DEFINES_ENTITIES = /<!ENTITY/i;
const YAML_KEY = /^\s*(- )?["']?[\w./$-]+["']?:(\s|$)/gm;
const YAML_SHAPE = /^(\s+\S|- |---)/m;
const SENTENCE = /[.!?]\s*$/m;
const FEWEST_YAML_KEYS = 3;
/** Text people can read: no control characters but tabs and line breaks. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they're what tells bytes from text
const READABLE = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+$/;

const PICTURES: { format: string; type: string; starts: number[] }[] = [
  { format: "PNG", type: "image/png", starts: [0x89, 0x50, 0x4e, 0x47] },
  { format: "JPEG", type: "image/jpeg", starts: [0xff, 0xd8, 0xff] },
  { format: "GIF", type: "image/gif", starts: [0x47, 0x49, 0x46, 0x38] },
];
const COMPRESSED: { step: string; format: CompressionFormat; starts: number[][] }[] = [
  { step: "gzip", format: "gzip", starts: [[0x1f, 0x8b]] },
  {
    step: "zlib",
    format: "deflate",
    starts: [
      [0x78, 0x01],
      [0x78, 0x5e],
      [0x78, 0x9c],
      [0x78, 0xda],
    ],
  },
];

/** The text so far, how it was reached, and how much may be opened. */
interface Reading {
  python: string;
  steps: string[];
  openedMost: number;
}

export interface ReadOptions {
  /** The most bytes a compressed value may open into. */
  openedMost?: number;
}

function payloadOf(kind: PayloadKind, text: string, reading: Reading, more: Partial<Payload> = {}): Payload {
  const steps = kind === "text" ? reading.steps : [...reading.steps, KIND_NAMES[kind]];
  return { kind, steps, python: reading.python, text, inner: new Map(), ...more };
}

export function bytesOf(base64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const characters = atob(base64.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(characters, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function textOf(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return READABLE.test(text) ? text : null;
  } catch {
    return null;
  }
}

function startsWith(bytes: Uint8Array, starts: number[]): boolean {
  return starts.every((byte, at) => bytes[at] === byte);
}

function pictureOf(bytes: Uint8Array): { format: string; type: string } | null {
  const found = PICTURES.find(({ starts }) => startsWith(bytes, starts));
  if (found) return found;
  const isWebp = new TextDecoder("latin1").decode(bytes.subarray(0, 12)).match(/^RIFF[\s\S]{4}WEBP$/);
  return isWebp ? { format: "WebP", type: "image/webp" } : null;
}

interface Opened {
  size: number;
  /** Null when it was stopped at the limit; `head` is how it starts. */
  bytes: Uint8Array<ArrayBuffer> | null;
  head: string;
}

/** Opens compressed bytes, stopping once they come to more than `most`; null when they can't be opened. */
async function decompressed(
  bytes: Uint8Array<ArrayBuffer>,
  format: CompressionFormat,
  most: number,
): Promise<Opened | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
      if (size > most) {
        reader.cancel().catch(() => undefined);
        const head = new TextDecoder().decode(parts[0]?.subarray(0, HEAD_BYTES));
        return { size, bytes: null, head };
      }
    }
  } catch {
    return null;
  }
  return { size, bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), head: "" };
}

async function readCompressed(
  bytes: Uint8Array<ArrayBuffer>,
  stored: number,
  reading: Reading,
): Promise<Payload | null> {
  const found = COMPRESSED.find(({ starts }) => starts.some((each) => startsWith(bytes, each)));
  if (!found) return null;
  const opened = await decompressed(bytes, found.format, reading.openedMost);
  if (!opened) return null;
  const inside = {
    ...reading,
    python: `${found.step}.decompress(${reading.python})`,
    steps: [...reading.steps, found.step],
  };
  const grew = { stored, opened: opened.size };
  if (!opened.bytes) return { ...payloadOf("text", opened.head, inside), kind: "packed", grew };
  return { ...(await readBytes(opened.bytes, stored, inside)), grew };
}

/** What bytes hold: something compressed, a picture, or text; else that they're bytes. */
async function readBytes(bytes: Uint8Array<ArrayBuffer>, stored: number, reading: Reading): Promise<Payload> {
  const picture = pictureOf(bytes);
  if (picture) {
    const source = `data:${picture.type};base64,${base64Of(bytes)}`;
    const shown = { source, format: picture.format, size: bytes.length };
    return { ...payloadOf("image", "", reading, { picture: shown }), steps: [...reading.steps, picture.format] };
  }
  const opened = await readCompressed(bytes, stored, reading);
  if (opened) return opened;
  const text = textOf(bytes);
  if (text !== null) return readText(text, { ...reading, python: `${reading.python}.decode()` });
  return payloadOf("binary", base64Of(bytes), reading);
}

function base64Of(bytes: Uint8Array): string {
  const parts: string[] = [];
  const PART = 8_192;
  for (let at = 0; at < bytes.length; at += PART) parts.push(String.fromCharCode(...bytes.subarray(at, at + PART)));
  return btoa(parts.join(""));
}

function readJson(text: string, reading: Reading): Payload | null {
  if (!/^[[{]/.test(text)) return null;
  const { deepest, isOpen } = jsonDepth(text);
  const value = deepest > DEEPEST ? undefined : parseJson(text);
  if (value === undefined) {
    const looksLikeJson = /^(\{\s*"|\[\s*[[{"])/.test(text);
    if (deepest > DEEPEST && looksLikeJson) return payloadOf("deep", text, reading, { levels: deepest });
    return looksLikeJson && (isOpen || /^\{\s*"[^"]*"\s*:/.test(text))
      ? payloadOf("broken", text, reading, { broken: { line: brokenLine(text), isCut: isOpen } })
      : null;
  }
  const repeated = text.length <= REPEATS_MOST_CHARS ? repeatedKeys(text) : [];
  return payloadOf("json", text, { ...reading, python: `json.loads(${reading.python})` }, { value, repeated });
}

function readJsonLines(text: string, reading: Reading): Payload | null {
  if (!text.startsWith("{") || !text.includes("\n")) return null;
  const values = text.split("\n").filter((line) => line.trim());
  if (values.length < 2 || !values.every((line) => line.trim().startsWith("{") && jsonDepth(line).deepest <= DEEPEST))
    return null;
  const value = values.map(parseJson);
  if (!value.every((each) => each !== undefined)) return null;
  const python = `[json.loads(line) for line in ${reading.python}.splitlines() if line.strip()]`;
  return payloadOf("lines", text, { ...reading, python }, { value });
}

function readXml(text: string, reading: Reading): Payload | null {
  if (!/^<[?!a-zA-Z]/.test(text)) return null;
  if (DEFINES_ENTITIES.test(text)) return payloadOf("guarded", text, reading);
  const parsed = text.endsWith(">") ? parseXml(text) : null;
  if (!parsed) return null;
  if (parsed.deepest > DEEPEST) return payloadOf("deep", text, reading, { levels: parsed.deepest });
  const { root } = parsed;
  const value = { [root.name]: xmlValue(root) };
  const python = `ET.fromstring(${reading.python})`;
  return payloadOf("xml", text, { ...reading, python }, { value, xml: root, isMixed: isMixed(root) });
}

function readJwt(text: string, reading: Reading): Payload | null {
  const [, headerPart = "", claimsPart = ""] = JWT.exec(text) ?? [];
  const partOf = (part: string) => parseJson(textOf(bytesOf(part) ?? new Uint8Array()) ?? "");
  const header = partOf(headerPart);
  const claims = partOf(claimsPart);
  if (!isMap(header) || !isMap(claims)) return null;
  const python = `jwt.decode(${reading.python}, options={"verify_signature": False})`;
  return payloadOf("jwt", text, { ...reading, python }, { value: { claims, header } });
}

async function readBase64(text: string, reading: Reading): Promise<Payload | null> {
  const [, , inAddress] = DATA_ADDRESS.exec(text) ?? [];
  const written = inAddress ?? text;
  if (written.length < SHORTEST_BASE64 || written.length % 4 !== 0 || !BASE64.test(written)) return null;
  const bytes = bytesOf(written);
  if (!bytes) return null;
  const encoded = inAddress ? `${reading.python}.split(",", 1)[1]` : reading.python;
  const inside = { ...reading, python: `base64.b64decode(${encoded})`, steps: [...reading.steps, "base64"] };
  const found = await readBytes(bytes, text.length, inside);
  return found.kind === "binary" ? null : found;
}

function readCsv(text: string, reading: Reading): Payload | null {
  if (!text.includes("\n")) return null;
  const table = parseCsv(text);
  if (!table) return null;
  const how = table.delimiter === "," ? "" : `, delimiter=${table.delimiter === "\t" ? '"\\t"' : '";"'}`;
  const python = `list(csv.DictReader(io.StringIO(${reading.python})${how}))`;
  return payloadOf("csv", text, { ...reading, python }, { value: table.rows });
}

/** Lines of 'Word: something' that end like sentences are notes, not YAML. */
function looksLikeYaml(text: string): boolean {
  if ((text.match(YAML_KEY) ?? []).length < FEWEST_YAML_KEYS) return false;
  return YAML_SHAPE.test(text) || (!SENTENCE.test(text) && !/^[A-Z][^:\n]*:/m.test(text));
}

async function readYaml(text: string, reading: Reading): Promise<Payload | null> {
  if (!looksLikeYaml(text)) return null;
  const { parseYaml } = await import("./yaml");
  const parsed = parseYaml(text);
  if (!parsed || !hasParts(parsed.value)) return null;
  const python = parsed.isMany ? `list(yaml.safe_load_all(${reading.python}))` : `yaml.safe_load(${reading.python})`;
  const { value, pythonKeys } = parsed;
  return payloadOf("yaml", text, { ...reading, python }, { value, pythonKeys });
}

async function readText(text: string, asWritten: Reading): Promise<Payload> {
  const trimmed = text.trim();
  const reading = trimmed === text ? asWritten : { ...asWritten, python: `${asWritten.python}.strip()` };
  const found = readJsonLines(trimmed, reading) ?? readJson(trimmed, reading) ?? readXml(trimmed, reading);
  if (found) return found;
  if (TRACEBACK.test(trimmed)) return payloadOf("trace", trimmed, reading);
  return (
    readJwt(trimmed, reading) ??
    (await readBase64(trimmed, reading)) ??
    readCsv(trimmed, reading) ??
    (await readYaml(text, asWritten)) ??
    payloadOf("text", text, asWritten)
  );
}

/** Whether a text is worth reading for a payload: most values of a big list are told at a glance not to be. */
function mayHoldMore(text: string): boolean {
  if (text.length <= SHORTEST_HOLDER) return false;
  if (/^\s*([[{<]|eyJ|data:)/.test(text) || text.includes("\n")) return true;
  return text.length >= SHORTEST_BASE64 && text.length % 4 === 0 && BASE64.test(text);
}

/** Reads what the values inside a payload hold, and theirs, into its `inner`. */
async function readInside(
  payload: Payload,
  layer: number,
  left: { reads: number },
  openedMost: number,
): Promise<Payload> {
  if (!hasParts(payload.value) || layer > LAYERS_MOST) return payload;
  const visit = async (value: Plain, path: string[]): Promise<void> => {
    if (hasParts(value)) {
      for (const [key, each] of Object.entries(value)) await visit(each, [...path, key]);
      return;
    }
    const isBinary = payload.special?.get(pathKey(path)) === "binary";
    if (typeof value !== "string" || !path.length || left.reads <= 0 || !(isBinary || mayHoldMore(value))) return;
    left.reads--;
    const reading = { python: pythonFor(payload, path), steps: [], openedMost };
    const bytes = isBinary ? bytesOf(value) : null;
    const found = bytes ? await readBytes(bytes, bytes.length, reading) : await readText(value, reading);
    const isWorthOpening = hasParts(found.value) || ["trace", "image"].includes(found.kind);
    if (isWorthOpening) payload.inner.set(pathKey(path), await readInside(found, layer + 1, left, openedMost));
  };
  await visit(payload.value, []);
  return payload;
}

/** What `value` holds, reached by `python`; `special` names the sets and bytes in it. */
export async function readPayload(
  value: Plain,
  python: string,
  special: Map<string, Special> = new Map(),
  { openedMost = OPENED_MOST }: ReadOptions = {},
): Promise<Payload> {
  const reading = { python, steps: [], openedMost };
  const left = { reads: INNER_MOST };
  if (hasParts(value)) {
    const kind = Array.isArray(value) ? "list" : "map";
    const native = { ...payloadOf(kind, "", reading, { value, special }), steps: [] };
    return readInside(native, 0, left, openedMost);
  }
  if (typeof value !== "string") return payloadOf("text", String(value), reading);
  const bytes = special.get("") === "binary" ? bytesOf(value) : null;
  const found = bytes
    ? await readBytes(bytes, bytes.length, { ...reading, python: `${python}.value` })
    : await readText(value, reading);
  return readInside(found, 0, left, openedMost);
}

const sources = new WeakMap<Payload, string>();

/** A payload's text laid out to read, worked out once. */
export function sourceOf(payload: Payload): string {
  const known = sources.get(payload);
  if (known !== undefined) return known;
  const source = writtenOut(payload);
  sources.set(payload, source);
  return source;
}

function writtenOut({ kind, text, value }: Payload): string {
  if (kind === "json") return layOutJson(text);
  if (kind === "xml") return layOutXml(text);
  if (kind === "map" || kind === "list" || kind === "jwt") return JSON.stringify(value, null, 2);
  return text;
}
