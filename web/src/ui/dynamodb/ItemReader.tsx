/**
 * One item whole, taking most of the page beside the list: under its key, or what it says when it's a log's line, a tab
 * for each payload it holds, read by what's in it (lib/payload/), with its first plain attributes above; then all its
 * attributes (ItemAttributes), the item as one JSON value, and reading it as code. A payload can be compared with
 * another item's. Up and down go to the next item, Esc or the ✕ closes it.
 */

import { GitCompare } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { OneItem } from "../../api/dynamodb";
import { copyText } from "../../blocks/actions";
import { counterpart, type ReadItem, readItem } from "../../lib/heldItems";
import { type KeyPart, keyParts, shortIds } from "../../lib/itemKey";
import { type LogLine, type LogShape, lineOf, rowOfItem, timeWords } from "../../lib/itemLog";
import type { Among } from "../../lib/itemsShown";
import type { Home } from "../../lib/links";
import { hasParts, isBlank } from "../../lib/payload/types";
import { counted } from "../../lib/payload/words";
import { humanSize } from "../../lib/progress";
import { expiryWords, itemAddress } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { LevelBadge } from "../LogLook";
import { GHOST, QUIET, STATUS } from "../look";
import { MoreMenu } from "../MoreMenu";
import { SmallTrouble } from "../nim/Said";
import { Compared } from "../payload/Compared";
import { Kind } from "../payload/Kind";
import { CopyLater, PayloadBox } from "../payload/PayloadBox";
import { MORE_BUTTON } from "../payload/Value";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";
import { AllWith, ItemAttributes, meaningOf, WithFiles } from "./ItemAttributes";

const FACTS_SHOWN = 10;
/** A longer message is set smaller: it's text to read, not a heading. */
const HEADING_CHARS = 320;
const TABS = "aa-ddb-parts tw:flex tw:gap-5 tw:overflow-x-auto tw:border-b tw:border-line tw:[scrollbar-width:thin]";
const TAB = [
  "tw:flex-none tw:inline-flex tw:items-baseline tw:gap-1.5 tw:p-0 tw:pb-2 tw:border-0 tw:border-b-2",
  "tw:border-transparent tw:bg-transparent tw:text-muted tw:text-[.84rem] tw:font-semibold tw:cursor-pointer",
  "tw:hover:text-ink tw:[&.aa-on]:text-ink tw:[&.aa-on]:border-ink",
].join(" ");

/** What an open item shows: one payload, by its attribute's name, or all of the item, laid out, as JSON or as code. */
type Part = { kind: "payload"; name: string } | { kind: "attributes" } | { kind: "whole" } | { kind: "code" };

/** An item read whole, with what each attribute holds; null until it's in. */
export function useItem(table: string, itemKey: string): { read: ReadItem | null; error: string } {
  const { data, error } = useRead<OneItem>(itemKey ? itemAddress(table, itemKey) : null);
  const [read, setRead] = useState<ReadItem | null>(null);
  useEffect(() => {
    let isCurrent = true;
    if (data) readItem(data).then((found) => isCurrent && setRead(found));
    return () => {
      isCurrent = false;
    };
  }, [data]);
  return { read: read && read.item === data ? read : null, error };
}

interface FactsProps {
  table: string;
  read: ReadItem;
  ttlAttribute: string;
  among: Among;
  onAll: () => void;
}

/** The first of an item's own plain attributes in even columns, over a payload; not what its key or every item says. */
function Facts({ table, read, ttlAttribute, among, onAll }: FactsProps) {
  const { paths } = read.item;
  const inKey = new Set(sortParts(read.item).map(({ name }) => name));
  const own = read.facts.filter(({ name, value }) => !isBlank(value) && !inKey.has(name) && !among.same.includes(name));
  const shown = own.slice(0, FACTS_SHOWN);
  const left = read.facts.length - shown.length;
  if (!read.facts.length) return null;
  return (
    <div class="aa-ddb-facts tw:flex tw:flex-col tw:gap-2">
      {shown.length ? (
        <dl class="tw:m-0 tw:grid tw:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] tw:gap-x-6 tw:gap-y-2">
          {shown.map((field) => {
            const path = paths.find((each) => each.index && each.attribute === field.name);
            const meaning = meaningOf(field, ttlAttribute);
            const text = String(field.value);
            return (
              <div key={field.name} class="tw:min-w-0">
                <dt class="tw:text-[.76rem] tw:text-muted">{field.name}</dt>
                <dd class="tw:m-0 tw:font-mono tw:text-[.82rem] tw:[overflow-wrap:anywhere]" title={text}>
                  {path ? <AllWith table={table} path={path} /> : shortIds(text)}
                  {meaning ? <span class="tw:block tw:font-sans tw:text-[.76rem] tw:text-muted">{meaning}</span> : null}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : null}
      {left ? (
        <button type="button" class={`${MORE_BUTTON} tw:self-start`} onClick={onAll}>
          {`${counted(left, "more attribute")}`}
        </button>
      ) : null}
    </div>
  );
}

function keyWords(item: OneItem): string[] {
  return item.fields.filter(({ role }) => role).map(({ value }) => String(value));
}

/** The last of its key's attributes cut into parts, named by the attributes that hold the same. */
function sortParts(item: OneItem): KeyPart[] {
  const others = item.fields.filter(({ role, value }) => !role && !hasParts(value) && !isBlank(value));
  return keyParts(
    keyWords(item).at(-1) ?? "",
    others.map(({ name, value }) => ({ name, text: String(value) })),
  );
}

/** A log line's message in place of a title, each S3 file in it a link. */
function Said({ line }: { line: LogLine }) {
  const message = line.message.trim();
  const isHeading = message.length <= HEADING_CHARS && !message.includes("\n");
  return (
    <div class="aa-ddb-said tw:flex tw:flex-col tw:items-start tw:gap-2.5">
      <h2
        class={`tw:m-0 tw:font-mono tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] ${
          isHeading
            ? "tw:text-[1.06rem] tw:leading-[1.55] tw:font-medium"
            : "tw:text-[.86rem] tw:leading-[1.6] tw:font-normal"
        }`}
      >
        <WithFiles text={message} />
      </h2>
      <CopyLater label="Copy message" text={() => line.message} />
    </div>
  );
}

interface HeadProps {
  table: string;
  item: OneItem | null;
  /** The item as a log's line; null for any other. */
  line: LogLine | null;
  group: string;
  back: ComponentChildren;
  isWide: boolean;
  onStep: (by: number) => void;
  onWide: (() => void) | null;
}

/** Which item it is: its key, or for a log's line its level, step and time. */
function Head({ table, item, line, group, back, isWide, onStep, onWide }: HeadProps) {
  const [partition = "", ...sort] = item ? keyWords(item) : [];
  const own = item?.paths.find((path) => !path.index);
  return (
    <div class="tw:flex tw:items-center tw:gap-2 tw:min-h-8">
      {back}
      {back ? <span class="tw:text-muted">/</span> : null}
      {line ? (
        <div class="tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-3 tw:min-w-0 tw:text-[.86rem]">
          <LevelBadge level={line.level} word={line.levelWord} />
          {group ? <span class="tw:font-semibold">{group}</span> : null}
          <span class="tw:text-muted" title={line.time}>
            {timeWords(line.time)}
            {line.when.startsWith("+") ? `, ${line.when.slice(1)} after the start` : ""}
          </span>
        </div>
      ) : (
        <h2
          class="tw:m-0 tw:min-w-0 tw:font-mono tw:text-[1rem] tw:font-semibold tw:[overflow-wrap:anywhere]"
          title={item ? keyWords(item).join(" / ") : ""}
        >
          {sort.length ? (
            <span class="tw:font-normal tw:text-muted">
              {own ? <AllWith table={table} path={own} /> : partition}
              {" / "}
            </span>
          ) : (
            shortIds(partition)
          )}
          {shortIds(sort.join(" / "))}
        </h2>
      )}
      <span class={`${QUIET} tw:whitespace-nowrap`}>{item ? humanSize(item.size) : ""}</span>
      <span class="tw:ml-auto" />
      <MoreMenu
        label="More for this item"
        items={[
          { label: "The item above", keys: "↑", act: () => onStep(-1) },
          { label: "The item below", keys: "↓", act: () => onStep(1) },
          ...(onWide ? [{ label: isWide ? "Show the list" : "Hide the list", act: onWide }] : []),
          ...(item
            ? [
                { label: "Copy its key", act: () => copyText(keyWords(item).join(" / ")) },
                { label: "Copy the whole item", act: () => copyText(item.json) },
              ]
            : []),
        ]}
      />
    </div>
  );
}

interface PartTabsProps {
  read: ReadItem;
  part: Part;
  onPart: (part: Part) => void;
}

function PartTabs({ read, part, onPart }: PartTabsProps) {
  const tab = (to: Part, label: string, isOn: boolean) => (
    <button
      key={label}
      type="button"
      class={`${TAB} tw:font-sans${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={() => onPart(to)}
    >
      {label}
    </button>
  );
  return (
    <div class={TABS}>
      {read.payloads.map(({ name, payload }) => {
        const isOn = part.kind === "payload" && part.name === name;
        return (
          <button
            key={`payload ${name}`}
            type="button"
            class={`${TAB} tw:font-mono${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            onClick={() => onPart({ kind: "payload", name })}
          >
            {name}
            <Kind payload={payload} />
          </button>
        );
      })}
      {tab({ kind: "attributes" }, "Attributes", part.kind === "attributes")}
      {tab({ kind: "whole" }, "JSON", part.kind === "whole")}
      {tab({ kind: "code" }, "Code", part.kind === "code")}
    </div>
  );
}

interface Comparing {
  /** The key of the item compared with; '' for none. */
  withKey: string;
  start: (payloadName: string) => void;
  stop: () => void;
}

interface ItemReaderProps {
  table: string;
  ttlAttribute: string;
  home: Home;
  /** The open item's key, as its row carries it. */
  itemKey: string;
  /** What the items read have in common. */
  among: Among;
  /** What's searched for in the list, marked here too. */
  words: string;
  comparing: Comparing;
  isWide: boolean;
  /** The way back to the list, when it isn't beside the item. */
  back: ComponentChildren;
  onWide: (() => void) | null;
  onStep: (by: number) => void;
  onFind: (text: string) => void;
  onClose: () => void;
}

/** The comparison of one payload with the same one of another item. */
function Comparison({ read, name, table, withKey }: { read: ReadItem; name: string; table: string; withKey: string }) {
  const other = useItem(table, withKey);
  const own = read.payloads.find((each) => each.name === name);
  const match = other.read ? counterpart(name, other.read.payloads) : null;
  if (!withKey) return <p class={QUIET}>Pick another item in the list to compare this one with.</p>;
  if (other.error) return <SmallTrouble class={STATUS}>{other.error}</SmallTrouble>;
  if (!other.read || !own) return <p class={QUIET}>Reading the other item…</p>;
  if (!match) return <p class={QUIET}>That item holds nothing that can be compared value by value. Pick another.</p>;
  const names = [keyWords(read.item), keyWords(other.read.item)].map((words) => words.at(-1) ?? "");
  const [ownName = "", otherName = ""] =
    names[0] === names[1] ? [keyWords(read.item)[0], keyWords(other.read.item)[0]] : names;
  return <Compared one={{ name: ownName, payload: own.payload }} other={{ name: otherName, payload: match.payload }} />;
}

/** One payload of the item, with its tools. */
function OnePayload({ read, name, ...props }: ItemReaderProps & { read: ReadItem; name: string }) {
  const { table, home, words, comparing, onFind } = props;
  const held = read.payloads.find((each) => each.name === name);
  const [isComparing, setComparing] = useState(false);
  if (!held) return null;
  const { payload, value } = held;
  const compare = () => {
    if (isComparing) comparing.stop();
    else comparing.start(name);
    setComparing(!isComparing);
  };
  const stop = () => {
    if (isComparing) comparing.stop();
    setComparing(false);
  };
  return (
    <PayloadBox
      payload={payload}
      stored={() => (typeof value === "string" ? value : JSON.stringify(value))}
      words={words}
      home={home}
      remembersAs={`${table}/${name}`}
      onFind={onFind}
      onLook={stop}
      tools={
        payload.value === undefined ? null : (
          <button type="button" class={GHOST} aria-pressed={isComparing} onClick={compare}>
            <Icon of={GitCompare} />
            {isComparing ? "Stop comparing" : "Compare"}
          </button>
        )
      }
      instead={isComparing ? <Comparison read={read} name={name} table={table} withKey={comparing.withKey} /> : null}
    />
  );
}

function notesOf(item: OneItem, ttlAttribute: string): Record<string, string> {
  return Object.fromEntries(
    item.fields.map(({ name, type, role, value }) => {
      const expires = name === ttlAttribute ? `, ${expiryWords(value)}` : "";
      return [name, `${role ? `${role}, ${type}` : type}${expires}`];
    }),
  );
}

/** The item as a line of the log it's in; null when it isn't one. */
function lineIn(item: OneItem | undefined, log: LogShape | null): LogLine | null {
  if (!item || !log) return null;
  const line = lineOf(rowOfItem(item), 0, log);
  return line.message.trim() ? line : null;
}

/** An item without the message its heading says; one that's more than text keeps its tab. */
function withoutSaid(read: ReadItem, message: string): ReadItem {
  const isSaid = (each: ReadItem["payloads"][number]) => each.name === message && each.payload.kind === "text";
  return {
    ...read,
    payloads: read.payloads.filter((each) => !isSaid(each)),
    facts: read.facts.filter(({ name }) => name !== message),
  };
}

/** The item with this key, read whole when it's opened. */
export function ItemReader(props: ItemReaderProps) {
  const { table, ttlAttribute, home, itemKey, among, words, back, isWide, onWide, onStep, onFind, onClose } = props;
  const { read: whole, error } = useItem(table, itemKey);
  const line = useMemo(() => lineIn(whole?.item, among.log), [whole, among.log]);
  const said = line && among.log ? among.log.message : "";
  const read = useMemo(() => (whole && said ? withoutSaid(whole, said) : whole), [whole, said]);
  const group = String(whole?.item.fields.find(({ name }) => name === among.log?.group)?.value ?? "");
  const [asked, setAsked] = useState<Part | null>(null);
  useEscape(onClose);
  const part = useMemo<Part>(() => {
    const [first] = read?.payloads ?? [];
    const isThere = asked?.kind !== "payload" || read?.payloads.some(({ name }) => name === asked.name);
    if (asked && isThere) return asked;
    return first ? { kind: "payload", name: first.name } : { kind: "attributes" };
  }, [read, asked]);
  const showPayload = (name: string) => setAsked({ kind: "payload", name });
  return (
    <section class="aa-ddb-item tw:flex tw:flex-col tw:gap-3 tw:min-w-0" aria-label="Item">
      <Head table={table} item={read?.item ?? null} {...{ line, group, back, isWide, onStep, onWide }} />
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {!read && !error ? <p class={QUIET}>Reading the item…</p> : null}
      {read ? (
        <>
          {line ? <Said line={line} /> : null}
          <PartTabs read={read} part={part} onPart={setAsked} />
          {part.kind === "code" ? <CodeTabs snippets={read.item.snippets} call={read.item.call} /> : null}
          {part.kind === "payload" ? (
            <Facts {...{ table, read, ttlAttribute, among }} onAll={() => setAsked({ kind: "attributes" })} />
          ) : null}
          {part.kind === "attributes" ? (
            <ItemAttributes
              key={itemKey}
              {...{ table, read, ttlAttribute, among }}
              said={read.payloads.some(({ name }) => name === said) ? [] : [said]}
              onPayload={showPayload}
            />
          ) : null}
          {part.kind === "payload" ? (
            <OnePayload key={`${itemKey} ${part.name}`} {...props} read={read} name={part.name} />
          ) : null}
          {part.kind === "whole" ? (
            <PayloadBox
              payload={read.whole}
              stored={() => read.item.json}
              words={words}
              home={home}
              remembersAs={table}
              notes={notesOf(read.item, ttlAttribute)}
              onFind={onFind}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
