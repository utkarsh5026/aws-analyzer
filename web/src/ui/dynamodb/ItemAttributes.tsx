/**
 * An open item's attributes, a line each with the names in one column and the values in another: what's its own on the
 * left, its key on the right cut into the parts it's made of, and what every item read holds the same folded below.
 */

import { Check, Copy } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { ItemField, OneItem } from "../../api/dynamodb";
import { useCopied } from "../../blocks/actions";
import { filePage } from "../../lib/filePage";
import type { ReadItem } from "../../lib/heldItems";
import { keyParts, s3Parts } from "../../lib/itemKey";
import type { Among } from "../../lib/itemsShown";
import { hasParts, isBlank, type Payload } from "../../lib/payload/types";
import { counted, momentOf, summaryOf } from "../../lib/payload/words";
import { expiryWords, itemsRoute, NO_QUERY } from "../../lib/tablePage";
import { Icon } from "../Icon";
import { QUIET } from "../look";
import { SMALL_BOX } from "../payload/ColumnPicker";
import { Kind } from "../payload/Kind";
import { MORE_BUTTON } from "../payload/Value";

/** More attributes than this get a box to find one. */
const FEW = 14;
const SHOWN_MOST = 300;
const HEAD = "tw:m-0 tw:mb-1 tw:text-[.84rem] tw:font-semibold";
const LINES = "tw:m-0 tw:grid tw:grid-cols-[minmax(110px,max-content)_minmax(0,1fr)] tw:text-[.84rem]";
const LINE = [
  "aa-ddb-line tw:grid tw:grid-cols-subgrid tw:col-span-2 tw:gap-x-6 tw:py-1.5",
  "tw:[&:not(:first-child)]:border-t tw:[&:not(:first-child)]:border-line",
].join(" ");
const NAME = "tw:text-muted tw:[overflow-wrap:anywhere] tw:max-w-60";
const VALUE = "tw:m-0 tw:flex tw:items-start tw:gap-2 tw:min-w-0";
const COPY = [
  "tw:flex-none tw:ml-auto tw:p-0.5 tw:border-0 tw:bg-transparent tw:text-muted tw:cursor-pointer tw:opacity-0",
  "tw:hover:text-ink tw:focus-visible:opacity-100 tw:[.aa-ddb-line:hover_&]:opacity-100",
].join(" ");
const LINK = "tw:text-inherit tw:underline tw:decoration-line-2 tw:[text-underline-offset:3px] tw:hover:decoration-ink";

export type Path = OneItem["paths"][number];

/** A key's value as a link to every item that has it. */
export function AllWith({ table, path }: { table: string; path: Path }) {
  const words = `All with ${path.attribute} = ${path.value}`;
  return (
    <a
      class={LINK}
      title={path.index ? `${words}, on ${path.index}` : words}
      aria-label={words}
      href={itemsRoute(table, { ...NO_QUERY, index: path.index, partition: path.value })}
    >
      {path.value}
    </a>
  );
}

/** A text with each S3 file it names a link to its page. */
export function WithFiles({ text }: { text: string }) {
  return (
    <>
      {s3Parts(text).map((part, at) =>
        part.isFile ? (
          <a key={at} class={LINK} href={filePage(part.text)}>
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

/** What a plain value stands for, when it says less than it means: a date, or when the item expires. */
export function meaningOf({ name, value }: ItemField, ttlAttribute: string): string {
  return name === ttlAttribute ? expiryWords(value) : momentOf(value);
}

interface LineProps {
  name: string;
  /** What Copy copies; '' for nothing. */
  text: string;
  meaning?: string;
  children: ComponentChildren;
}

function Line({ name, text, meaning = "", children }: LineProps) {
  const [copied, copy] = useCopied();
  return (
    <div class={LINE}>
      <dt class={NAME}>{name}</dt>
      <dd class={VALUE}>
        <span class="tw:min-w-0 tw:font-mono tw:text-[.82rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
          {children}
          {meaning ? <span class="tw:block tw:font-sans tw:text-[.78rem] tw:text-muted">{meaning}</span> : null}
        </span>
        {text ? (
          <button type="button" class={COPY} aria-label={`Copy ${name}`} title="Copy" onClick={() => copy(text)}>
            <Icon of={copied ? Check : Copy} size={13} alone />
          </button>
        ) : null}
      </dd>
    </div>
  );
}

function Empty() {
  return <span class="tw:font-sans tw:text-muted">empty</span>;
}

/** The key: each attribute of it, the sort key by the parts it's made of. */
function KeyLines({ table, item }: { table: string; item: OneItem }) {
  const others = item.fields
    .filter(({ role, value }) => !role && !hasParts(value))
    .map(({ name, value }) => ({ name, text: isBlank(value) ? "" : String(value) }));
  const own = item.paths.find((path) => !path.index);
  return (
    <dl class={LINES}>
      {item.fields
        .filter(({ role }) => role)
        .map(({ name, value }) => {
          const text = String(value);
          const parts = keyParts(text, others);
          return (
            <Line key={name} name={name} text={text}>
              {own?.attribute === name ? (
                <AllWith table={table} path={own} />
              ) : parts.length > 1 ? (
                parts.map((part, at) => (
                  <span key={at} class="aa-ddb-keypart tw:block">
                    {part.name ? <span class="tw:text-muted">{`${part.name} `}</span> : null}
                    {part.text}
                  </span>
                ))
              ) : (
                text
              )}
            </Line>
          );
        })}
    </dl>
  );
}

interface FieldLinesProps {
  table: string;
  fields: ItemField[];
  paths: Path[];
  ttlAttribute: string;
  payloads: Map<string, Payload>;
  onPayload: (name: string) => void;
}

function FieldLines({ table, fields, paths, ttlAttribute, payloads, onPayload }: FieldLinesProps) {
  return (
    <dl class={LINES}>
      {fields.map((field) => {
        const { name, value } = field;
        const payload = payloads.get(name);
        const path = paths.find((each) => each.index && each.attribute === name);
        if (payload)
          return (
            <Line key={name} name={name} text="">
              <Kind payload={payload} />{" "}
              <button type="button" class={`${MORE_BUTTON} tw:text-left`} onClick={() => onPayload(name)}>
                {summaryOf(payload) || "Open"}
              </button>
            </Line>
          );
        const text = isBlank(value) || hasParts(value) ? "" : String(value);
        return (
          <Line key={name} name={name} text={text} meaning={meaningOf(field, ttlAttribute)}>
            {path ? <AllWith table={table} path={path} /> : text ? <WithFiles text={text} /> : <Empty />}
          </Line>
        );
      })}
    </dl>
  );
}

interface ItemAttributesProps {
  table: string;
  read: ReadItem;
  ttlAttribute: string;
  among: Among;
  /** The attributes the heading above says already. */
  said: string[];
  onPayload: (name: string) => void;
}

export function ItemAttributes({ table, read, ttlAttribute, among, said, onPayload }: ItemAttributesProps) {
  const [typed, setTyped] = useState("");
  const { item } = read;
  const words = typed.trim().toLowerCase();
  const others = item.fields.filter(({ name, role }) => !role && !said.includes(name));
  const matches = ({ name, value }: ItemField) => `${name} ${JSON.stringify(value)}`.toLowerCase().includes(words);
  const found = words ? others.filter(matches) : others;
  const isSame = ({ name }: ItemField) => !words && among.same.includes(name);
  const own = found.filter((field) => !isSame(field));
  const same = found.filter(isSame);
  const drawn = {
    table,
    paths: item.paths,
    ttlAttribute,
    payloads: new Map(read.payloads.map(({ name, payload }) => [name, payload])),
    onPayload,
  };
  return (
    <div class="aa-ddb-attributes tw:flex tw:flex-col tw:gap-4">
      <div class="tw:grid tw:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] tw:gap-x-10 tw:gap-y-5 tw:items-start">
        <section aria-label="About this item">
          <div class="tw:flex tw:items-center tw:min-h-7">
            <h3 class={HEAD}>About this item</h3>
            {others.length > FEW ? (
              <input
                class={`${SMALL_BOX} tw:ml-auto`}
                aria-label="Find an attribute"
                placeholder="Find an attribute"
                value={typed}
                onInput={(event) => setTyped(event.currentTarget.value)}
              />
            ) : null}
          </div>
          {own.length ? <FieldLines {...drawn} fields={own.slice(0, SHOWN_MOST)} /> : null}
          {own.length > SHOWN_MOST ? (
            <p class={QUIET}>{`The first ${SHOWN_MOST} of ${own.length}: find the rest by name.`}</p>
          ) : null}
          {!own.length ? (
            <p class={`${QUIET} tw:m-0`}>
              {words ? `No attribute has “${typed.trim()}”.` : "Nothing that other items don't have too."}
            </p>
          ) : null}
        </section>
        <section aria-label="Key">
          <div class="tw:flex tw:items-center tw:min-h-7">
            <h3 class={HEAD}>Key</h3>
          </div>
          <KeyLines table={table} item={item} />
        </section>
      </div>
      {same.length ? (
        <details class="aa-ddb-same tw:border-t tw:border-line tw:pt-3">
          <summary class="tw:cursor-pointer tw:text-[.84rem] tw:text-muted tw:hover:text-ink">
            {`The same in all ${counted(among.total, "item")} read: ${same.map(({ name }) => name).join(", ")}`}
          </summary>
          <div class="tw:mt-2">
            <FieldLines {...drawn} fields={same} />
          </div>
        </details>
      ) : null}
    </div>
  );
}
