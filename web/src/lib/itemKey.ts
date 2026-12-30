/**
 * How an item's key and its long values are said in little room: a key made of parts ('RUN#7#2026-12-30#0004') cut into
 * them, each named by the attribute that holds the same value, what every item's key starts with left out, and IDs and
 * paths shortened to what tells them apart.
 */

const PARTS = "#";
/** A shorter start than this is left in: it costs little room and says what the item is. */
const SHARED_FEWEST = 12;
/** A shorter key reads whole. */
const LONG_KEY = 32;
const ID_SHOWN = 8;
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const WHOLE_NUMBER = /^\d+$/;
const S3_PATH = /s3:\/\/[^\s"'<>]*\/([^\s"'<>/]+)/g;
const S3_FILES = /(s3:\/\/[^\s"'<>/]+\/[^\s"'<>]*[^\s"'<>/.,;:)\]])/g;

/** An attribute and its value as text. */
export interface NamedText {
  name: string;
  text: string;
}

/** A piece of a key, `name` being the attribute that holds the same value; '' for none. */
export type KeyPart = NamedText;

function isSame(value: string, part: string): boolean {
  if (value === part) return true;
  return WHOLE_NUMBER.test(value) && WHOLE_NUMBER.test(part) && Number(value) === Number(part);
}

/** Parts named, in order, each by the first of the other attributes that holds it and hasn't named another. */
export function namedParts(parts: string[], others: NamedText[]): KeyPart[] {
  const free = others.filter((other) => other.text);
  return parts.map((part) => {
    const at = free.findIndex((other) => isSame(other.text, part));
    const [named] = at < 0 ? [] : free.splice(at, 1);
    return { name: named?.name ?? "", text: part };
  });
}

/** A long key cut into its parts and named; a short one, or one without parts, whole. */
export function keyParts(text: string, others: NamedText[]): KeyPart[] {
  const parts = text.split(PARTS).filter(Boolean);
  return parts.length < 2 || text.length < LONG_KEY ? [{ name: "", text }] : namedParts(parts, others);
}

/** What every key starts with, up to the end of a part: 'RUN#7#'; '' when it's too short to be worth leaving out. */
export function sharedStart(keys: string[]): string {
  const [first = "", ...others] = keys;
  if (!others.length) return "";
  let length = first.length;
  for (const key of others) while (!key.startsWith(first.slice(0, length))) length -= 1;
  const shared = first.slice(0, first.slice(0, length).lastIndexOf(PARTS) + 1);
  return shared.length >= SHARED_FEWEST && keys.every((key) => key.length > shared.length) ? shared : "";
}

/** A key without what they all start with: '…#0004'. */
export function withoutStart(key: string, start: string): string {
  return start && key.startsWith(start) ? `…${key.slice(start.length)}` : key;
}

/** Long IDs cut to their first characters: '6513270e…'. */
export function shortIds(text: string): string {
  return text.replace(UUID, (id) => `${id.slice(0, ID_SHOWN)}…`);
}

/** A sentence for one line of a list: its first line, S3 paths as their file's name, IDs shortened. */
export function shortened(text: string): string {
  const [line = ""] = text.trim().split("\n");
  return shortIds(line.replace(S3_PATH, "…/$1"));
}

export interface SaidPart {
  text: string;
  isFile: boolean;
}

/** A text cut where the S3 files it names begin and end. */
export function s3Parts(text: string): SaidPart[] {
  return text
    .split(S3_FILES)
    .map((part, at) => ({ text: part, isFile: at % 2 === 1 }))
    .filter((part) => part.text);
}
