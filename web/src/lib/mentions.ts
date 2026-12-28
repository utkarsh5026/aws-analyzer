/**
 * Files named in a question with @, the pure side: the @ being typed at the cursor ('look at @par'), the text once a
 * file is picked for it, and the files a question names ('@src/db.py', or '@db.py:20-30' for some of its lines), which
 * go with it so the agent reads those files rather than guess which ones were meant.
 */

import type { PageFile } from "../api/code";
import type { FocusPart } from "./askFocus";

/** At most this many of a question's files go with it. */
export const MOST_MENTIONED = 5;
const MENTION_KEY = "mentioned_file";
const TYPED = /(?:^|[\s([{"'`,])@([^\s@]*)$/;
const NAMED = /(?:^|[\s([{"'`,])@([^\s@]+)/g;
const TRAILING = /[.,;:!?)\]}"'`]+$/;
const LINES = /^(.+?):(\d+)(?:-(\d+))?$/;

/** An @ being typed: where it starts in the text, and what follows it so far. */
export interface TypedMention {
  from: number;
  query: string;
}

/** A file a question names: its path, and the lines ('20-30', '' for all of it). */
export interface MentionedFile {
  file: string;
  lines: string;
}

/** The @ the cursor is at the end of, null when it's in none (an email address isn't one). */
export function mentionAt(text: string, caret: number): TypedMention | null {
  const match = TYPED.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[1] ?? "";
  return { from: caret - query.length - 1, query };
}

/** The text with a file picked for the @ being typed, and where the cursor goes: after it and a space. */
export function withMention(text: string, typed: TypedMention, file: string): { text: string; caret: number } {
  const before = `${text.slice(0, typed.from)}@${file} `;
  const after = text.slice(typed.from + 1 + typed.query.length);
  return { text: before + after.replace(/^ /, ""), caret: before.length };
}

/** The file a name stands for: its whole path, else the only file called that; '' for none, or for several. */
function fileCalled(name: string, files: PageFile[]): string {
  if (files.some((file) => file.path === name)) return name;
  const called = files.filter((file) => file.path.endsWith(`/${name}`));
  return called.length === 1 ? (called[0]?.path ?? "") : "";
}

function readMention(typed: string, files: PageFile[]): MentionedFile | null {
  const whole = fileCalled(typed, files);
  if (whole) return { file: whole, lines: "" };
  const parts = LINES.exec(typed);
  const file = parts ? fileCalled(parts[1] ?? "", files) : "";
  if (!parts || !file) return null;
  return { file, lines: parts[3] ? `${parts[2]}-${parts[3]}` : (parts[2] ?? "") };
}

/** The files a question names with @, each once, in order. A secrets file isn't one: its text is never read. */
export function mentionsIn(text: string, files: PageFile[]): MentionedFile[] {
  const readable = files.filter((file) => file.kind !== "secret");
  const found = new Map<string, MentionedFile>();
  for (const match of text.matchAll(NAMED)) {
    const mention = readMention((match[1] ?? "").replace(TRAILING, ""), readable);
    if (mention) found.set(mentionWords(mention), mention);
  }
  return [...found.values()].slice(0, MOST_MENTIONED);
}

/** How a person reads it: '@src/db.py', '@src/db.py:20-30'. */
export function mentionWords({ file, lines }: MentionedFile): string {
  return lines ? `@${file}:${lines}` : `@${file}`;
}

/** The files a question names, as its focus carries them. */
export function mentionParts(mentions: MentionedFile[]): FocusPart[] {
  return mentions.map((mention) => {
    const words = mentionWords(mention);
    return { key: MENTION_KEY, value: words.slice(1), text: words };
  });
}

/** Whether a chip of an answer's focus is a file its question named, not the lines it was about. */
export function isMention(chip: string): boolean {
  return chip.startsWith("@");
}
