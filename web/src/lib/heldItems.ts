/**
 * What a table's items hold, worked out in the page from each row's whole values: the payloads in it with a line on each,
 * the columns worth showing beside them, and the text a search looks through, inside compressed payloads too.
 */

import type { ItemRow, OneItem } from "../api/dynamodb";
import { readPayload } from "./payload/detect";
import { COLUMNS_SHOWN, type ColumnKinds, columnKinds, mostTelling } from "./payload/shape";
import { own, type Payload, type Plain, type PlainMap, pathKey, pathOf, type Special } from "./payload/types";
import { isPayload, searchedText, summaryOf } from "./payload/words";

/** How far a list opens a compressed payload to say what it holds: an item that's opened is opened further. */
const LIST_OPENS_MOST = 1024 * 1024;

/** What DynamoDB itself nests, which says less about an item than a format found in its text. */
const NATIVE = new Set(["map", "list"]);

/** The payloads found in texts first, then the table's own maps and lists. */
function byInterest<Held extends { payload: Payload }>(payloads: Held[]): Held[] {
  return payloads.sort((one, other) => Number(NATIVE.has(one.payload.kind)) - Number(NATIVE.has(other.payload.kind)));
}

export interface HeldPayload {
  name: string;
  payload: Payload;
  summary: string;
}

export interface HeldItem {
  payloads: HeldPayload[];
  /** Everything it says, in lowercase. */
  searched: string;
}

/** What one row holds. */
export async function holdings(row: ItemRow): Promise<HeldItem> {
  const payloads: HeldPayload[] = [];
  for (const [name, value] of Object.entries(row.whole)) {
    const isBytes = own(row.cells, name)?.type === "B";
    const special = new Map<string, Special>(isBytes ? [["", "binary"]] : []);
    const payload = await readPayload(value, "", special, { openedMost: LIST_OPENS_MOST });
    if (isPayload(payload)) payloads.push({ name, payload, summary: summaryOf(payload) });
  }
  const cells = Object.entries(row.cells).map(([name, cell]) => `${name} ${cell.text}`.toLowerCase());
  const whole = Object.values(row.whole).filter((value) => typeof value === "string");
  const inside = payloads.map((held) => searchedText(held.payload));
  return {
    payloads: byInterest(payloads),
    searched: [...cells, ...whole.map((text) => text.toLowerCase()), ...inside].join("\n"),
  };
}

/** The cells of rows as values, for what tells them apart; a cell that isn't there stays out. */
function cellRows(rows: ItemRow[]): PlainMap[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row.cells).map(([name, cell]) => [
        name,
        cell.text === '""' || cell.type === "NULL" ? "" : cell.text,
      ]),
    ),
  );
}

/** A column this share of the items have is shown; one that only a few have waits under Columns. */
const COMMON_SHARE = 0.25;

export interface ItemColumns {
  /** The key's, always shown first. */
  keys: string[];
  /** The others' kinds, each holding payloads left out of `shown`. */
  kinds: ColumnKinds;
  payloads: string[];
  /** The ones shown until someone picks. */
  shown: string[];
}

/** The columns a list of items has, and which to show: every plain one when they fit, else those that tell rows apart. */
export function itemColumns(rows: ItemRow[], columns: string[], keys: string[], held: HeldItem[]): ItemColumns {
  const payloads = new Set(held.flatMap((item) => item.payloads.map(({ name }) => name)));
  const others = new Set(columns.filter((column) => !keys.includes(column)));
  const known = columnKinds(cellRows(rows));
  const among = (names: string[]) => names.filter((name) => others.has(name));
  const kinds: ColumnKinds = {
    all: [...others],
    different: among(known.different),
    same: among(known.same),
    empty: among(known.empty),
    shown: [],
  };
  const plain = [...others].filter((column) => !payloads.has(column));
  const filled = plain.filter((column) => !kinds.empty.includes(column));
  const common = filled.filter(
    (column) => rows.filter((row) => Object.hasOwn(row.cells, column)).length >= rows.length * COMMON_SHARE,
  );
  const usual = common.length ? common : filled;
  const different = usual.filter((column) => kinds.different.includes(column));
  const shown =
    usual.length <= COLUMNS_SHOWN ? usual : mostTelling(different.length ? different : usual, COLUMNS_SHOWN);
  return { keys, kinds, payloads: [...payloads], shown };
}

/** An open item: each attribute that holds a payload, the plain ones, and the item as one value. */
export interface ReadItem {
  item: OneItem;
  payloads: { name: string; payload: Payload; value: Plain }[];
  facts: OneItem["fields"];
  whole: Payload;
}

function specialOf(field: OneItem["fields"][number]): Map<string, Special> {
  return new Map(field.special.map(({ path, kind }) => [pathKey(path), kind]));
}

/** Reads what every attribute of an item holds. */
export async function readItem(item: OneItem): Promise<ReadItem> {
  const whole = await readPayload(null, "item");
  whole.kind = "map";
  whole.value = Object.fromEntries(item.fields.map(({ name, value }) => [name, value]));
  whole.special = new Map();
  const read: ReadItem = { item, payloads: [], facts: [], whole };
  for (const field of item.fields) {
    const { name, value } = field;
    const special = specialOf(field);
    const payload = await readPayload(value, `item[${JSON.stringify(name)}]`, special);
    for (const [path, kind] of special) whole.special.set(pathKey([name, ...pathOf(path)]), kind);
    if (payload.kind === "map" || payload.kind === "list")
      for (const [path, inner] of payload.inner) whole.inner.set(pathKey([name, ...pathOf(path)]), inner);
    else if (payload.kind !== "text") whole.inner.set(name, payload);
    if (isPayload(payload)) read.payloads.push({ name, payload, value });
    else if (!field.role) read.facts.push(field);
  }
  byInterest(read.payloads);
  return read;
}

/** The payload of `other` that says the same kind of thing as this one: the attribute of the same name, else its first with values. */
export function counterpart<Held extends { name: string; payload: Payload }>(name: string, other: Held[]): Held | null {
  const comparable = other.filter(({ payload }) => payload.value !== undefined);
  return comparable.find((each) => each.name === name) ?? comparable[0] ?? null;
}
