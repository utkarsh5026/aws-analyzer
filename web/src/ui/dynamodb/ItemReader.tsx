/**
 * One item whole, taking most of the page beside the list: its plain attributes in a strip, a tab for each payload it
 * holds, read by what's in it (lib/payload/), the whole item as one value, and reading it as code. A payload can be
 * compared with another item's. Up and down go to the next item, Esc or the ✕ closes it.
 */

import { GitCompare } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { ItemField, OneItem } from "../../api/dynamodb";
import { copyText } from "../../blocks/actions";
import { counterpart, type ReadItem, readItem } from "../../lib/heldItems";
import type { Home } from "../../lib/links";
import { hasParts, isBlank } from "../../lib/payload/types";
import { counted, momentOf } from "../../lib/payload/words";
import { humanSize } from "../../lib/progress";
import { expiryWords, itemAddress, itemsRoute, NO_QUERY } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { GHOST, QUIET, STATUS } from "../look";
import { MoreMenu } from "../MoreMenu";
import { SmallTrouble } from "../nim/Said";
import { SMALL_BOX } from "../payload/ColumnPicker";
import { Compared } from "../payload/Compared";
import { Kind } from "../payload/Kind";
import { PayloadBox } from "../payload/PayloadBox";
import { MORE_BUTTON } from "../payload/Value";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";

const FACTS_SHOWN = 10;
const FACTS_SPARE = 2;
const FACTS_MOST = 300;
const TABS = "aa-ddb-parts tw:flex tw:gap-5 tw:overflow-x-auto tw:border-b tw:border-line tw:[scrollbar-width:thin]";
const TAB = [
  "tw:flex-none tw:inline-flex tw:items-baseline tw:gap-1.5 tw:p-0 tw:pb-2 tw:border-0 tw:border-b-2",
  "tw:border-transparent tw:bg-transparent tw:text-muted tw:text-[.84rem] tw:font-semibold tw:cursor-pointer",
  "tw:hover:text-ink tw:[&.aa-on]:text-ink tw:[&.aa-on]:border-ink",
].join(" ");

/** What an open item shows: one payload, by its attribute's name, or all of the item. */
type Part = { kind: "payload"; name: string } | { kind: "whole" } | { kind: "code" };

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

type Path = OneItem["paths"][number];

/** A key's value as a link to every item that has it. */
function AllWith({ table, path }: { table: string; path: Path }) {
  const words = `All with ${path.attribute} = ${path.value}`;
  return (
    <a
      class="tw:text-inherit tw:underline tw:decoration-line-2 tw:[text-underline-offset:3px] tw:hover:decoration-ink"
      title={path.index ? `${words}, on ${path.index}` : words}
      aria-label={words}
      href={itemsRoute(table, { ...NO_QUERY, index: path.index, partition: path.value })}
    >
      {path.value}
    </a>
  );
}

interface FactProps {
  table: string;
  field: ItemField;
  isExpiry: boolean;
  path: Path | undefined;
}

function Fact({ table, field, isExpiry, path }: FactProps) {
  const { name, value } = field;
  const meaning = isExpiry ? expiryWords(value) : momentOf(value);
  const text = hasParts(value) ? "" : String(value);
  return (
    <div class="tw:min-w-0">
      <dt class="tw:text-[.76rem] tw:text-muted">{name}</dt>
      <dd class="tw:m-0 tw:font-mono tw:text-[.82rem] tw:[overflow-wrap:anywhere]">
        {path ? <AllWith table={table} path={path} /> : text || <span class="tw:font-sans tw:text-muted">empty</span>}
        {meaning ? <span class="tw:block tw:font-sans tw:text-[.76rem] tw:text-muted">{meaning}</span> : null}
      </dd>
    </div>
  );
}

/** The plain attributes in a strip; the first few of many, with a search over all of them. */
interface FactsProps {
  table: string;
  fields: ItemField[];
  paths: Path[];
  ttlAttribute: string;
}

function Facts({ table, fields, paths, ttlAttribute }: FactsProps) {
  const [isWhole, setWhole] = useState(false);
  const [typed, setTyped] = useState("");
  const words = typed.trim().toLowerCase();
  const isMany = fields.length > FACTS_SHOWN + FACTS_SPARE;
  const filled = fields.filter(({ value }) => !isBlank(value));
  const found = fields.filter(({ name, value }) => `${name} ${value}`.toLowerCase().includes(words));
  const listed = !isMany ? fields : words ? found : isWhole ? filled : filled.slice(0, FACTS_SHOWN);
  const empty = fields.length - filled.length;
  if (!fields.length) return null;
  return (
    <div class="aa-ddb-facts">
      <dl
        class={
          isMany && (isWhole || words)
            ? "tw:m-0 tw:grid tw:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] tw:gap-x-5 tw:gap-y-2 tw:max-h-64 tw:overflow-y-auto"
            : "tw:m-0 tw:flex tw:flex-wrap tw:gap-x-8 tw:gap-y-2"
        }
      >
        {listed.slice(0, FACTS_MOST).map((field) => (
          <Fact
            key={field.name}
            table={table}
            field={field}
            isExpiry={field.name === ttlAttribute}
            path={paths.find((path) => path.index && path.attribute === field.name)}
          />
        ))}
      </dl>
      {isMany ? (
        <div class="tw:flex tw:items-center tw:gap-3 tw:mt-2 tw:text-[.84rem]">
          <button type="button" class={MORE_BUTTON} onClick={() => setWhole(!isWhole)}>
            {isWhole ? "Show fewer" : `Show all ${counted(filled.length, "attribute")}`}
          </button>
          {empty ? <span class="tw:text-muted">{`${empty.toLocaleString("en-US")} are empty`}</span> : null}
          {listed.length > FACTS_MOST ? (
            <span class="tw:text-muted">{`The first ${FACTS_MOST}: find the rest by name.`}</span>
          ) : null}
          <input
            class={`${SMALL_BOX} tw:ml-auto`}
            aria-label="Find an attribute"
            placeholder="Find an attribute"
            value={typed}
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
        </div>
      ) : null}
    </div>
  );
}

function keyWords(item: OneItem): string[] {
  return item.fields.filter(({ role }) => role).map(({ value }) => String(value));
}

interface HeadProps {
  table: string;
  item: OneItem | null;
  back: ComponentChildren;
  isWide: boolean;
  onStep: (by: number) => void;
  onWide: (() => void) | null;
}

function Head({ table, item, back, isWide, onStep, onWide }: HeadProps) {
  const [partition = "", ...sort] = item ? keyWords(item) : [];
  const own = item?.paths.find((path) => !path.index);
  return (
    <div class="tw:flex tw:items-center tw:gap-2 tw:min-h-8">
      {back}
      {back ? <span class="tw:text-muted">/</span> : null}
      <h2 class="tw:m-0 tw:min-w-0 tw:font-mono tw:text-[1rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
        {sort.length ? (
          <span class="tw:font-normal tw:text-muted">
            {own ? <AllWith table={table} path={own} /> : partition}
            {" / "}
          </span>
        ) : (
          partition
        )}
        {sort.join(" / ")}
      </h2>
      <span class={`${QUIET} tw:whitespace-nowrap`}>{item ? humanSize(item.size) : ""}</span>
      <span class="tw:ml-auto" />
      <MoreMenu
        label="More for this item"
        items={[
          { label: "The item above", keys: "↑", act: () => onStep(-1) },
          { label: "The item below", keys: "↓", act: () => onStep(1) },
          ...(onWide ? [{ label: isWide ? "Show the list" : "Hide the list", act: onWide }] : []),
          ...(item ? [{ label: "Copy the whole item", act: () => copyText(item.json) }] : []),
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
      {tab({ kind: "whole" }, "All attributes", part.kind === "whole")}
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

/** The attributes that lead to other items: all there is to say above an item shown whole. */
function linked(read: ReadItem): ItemField[] {
  const names = read.item.paths.filter((path) => path.index).map((path) => path.attribute);
  return read.facts.filter(({ name }) => names.includes(name));
}

/** The item with this key, read whole when it's opened. */
export function ItemReader(props: ItemReaderProps) {
  const { table, ttlAttribute, home, itemKey, words, back, isWide, onWide, onStep, onFind, onClose } = props;
  const { read, error } = useItem(table, itemKey);
  const [asked, setAsked] = useState<Part | null>(null);
  useEscape(onClose);
  const part = useMemo<Part>(() => {
    const [first] = read?.payloads ?? [];
    const isThere = asked?.kind !== "payload" || read?.payloads.some(({ name }) => name === asked.name);
    if (asked && isThere) return asked;
    return first ? { kind: "payload", name: first.name } : { kind: "whole" };
  }, [read, asked]);
  return (
    <section class="aa-ddb-item tw:flex tw:flex-col tw:gap-3 tw:min-w-0" aria-label="Item">
      <Head table={table} item={read?.item ?? null} {...{ back, isWide, onStep, onWide }} />
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {!read && !error ? <p class={QUIET}>Reading the item…</p> : null}
      {read ? (
        <>
          <Facts
            table={table}
            fields={read.payloads.length ? read.facts : linked(read)}
            paths={read.item.paths}
            ttlAttribute={ttlAttribute}
          />
          <PartTabs read={read} part={part} onPart={setAsked} />
          {part.kind === "code" ? <CodeTabs snippets={read.item.snippets} call={read.item.call} /> : null}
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
