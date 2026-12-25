/**
 * One item whole, beside the list: every attribute with its type, nested ones as a tree to fold, when it expires, the
 * other items that share its keys (a link each), its JSON to copy, and reading it as code. Esc or the ✕ closes it.
 */

import { ArrowRight, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { ItemField, OneItem } from "../../api/dynamodb";
import { CopyButton } from "../../blocks/actions";
import { JsonTree } from "../../blocks/JsonTree";
import { humanSize } from "../../lib/progress";
import { expiryWords, itemAddress, itemsRoute, NO_QUERY } from "../../lib/tablePage";
import { JsonText } from "../Coloured";
import { Icon } from "../Icon";
import { B_PRE, B_WRAP, GHOST, OV_PANEL, QUIET, SEG, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";

const OPEN_LEVELS = 1;
const PANEL = [
  "aa-ddb-item tw:sticky tw:top-[calc(var(--bar)_+_52px)] tw:flex tw:flex-col tw:gap-3 tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_72px)] tw:overflow-y-auto",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");
const FIELD = "aa-ddb-field tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line tw:min-w-0";
const VALUE = "aa-ddb-value tw:font-mono tw:text-[.82rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]";

const LOOKS = ["Attributes", "JSON", "Code"] as const;
type Look = (typeof LOOKS)[number];

type TreeValue = Parameters<typeof JsonTree>[0]["value"];

function FieldValue({ field }: { field: ItemField }) {
  const { value } = field;
  if (value !== null && typeof value === "object")
    return <JsonTree value={value as TreeValue} openLevels={OPEN_LEVELS} />;
  if (value === "") return <span class={QUIET}>empty text</span>;
  return <span class={VALUE}>{value === null ? "null" : String(value)}</span>;
}

function Field({ field, expires }: { field: ItemField; expires: boolean }) {
  return (
    <div class={FIELD}>
      <dt class="tw:flex tw:items-baseline tw:gap-2 tw:mb-0.5">
        <strong class="tw:text-[.82rem] tw:font-semibold tw:[overflow-wrap:anywhere]">{field.name}</strong>
        <span class="tw:text-muted tw:text-[.74rem] tw:whitespace-nowrap">
          {field.role ? `${field.role}, ${field.type}` : field.type}
        </span>
      </dt>
      <dd class="tw:m-0">
        <FieldValue field={field} />
        {expires ? <span class="tw:block tw:text-muted tw:text-[.76rem]">{expiryWords(field.value)}</span> : null}
      </dd>
    </div>
  );
}

function Related({ table, item }: { table: string; item: OneItem }) {
  if (!item.paths.length) return null;
  return (
    <ul class="aa-ddb-related tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]">
      {item.paths.map((path) => (
        <li key={path.index}>
          <a
            class="tw:inline-flex tw:items-center tw:gap-1 tw:font-medium"
            href={itemsRoute(table, { ...NO_QUERY, index: path.index, partition: path.value })}
          >
            {`All with ${path.attribute} = ${path.value}`}
            <Icon of={ArrowRight} size={13} />
          </a>
          {path.index ? <span class="tw:text-muted tw:text-[.76rem]">{` on ${path.index}`}</span> : null}
        </li>
      ))}
    </ul>
  );
}

interface ItemPanelProps {
  table: string;
  ttlAttribute: string;
  /** The open item's key, as its row carries it. */
  itemKey: string;
  onClose: () => void;
}

/** The item with this key, read whole when it's opened. */
export function ItemPanel({ table, ttlAttribute, itemKey, onClose }: ItemPanelProps) {
  const [look, setLook] = useState<Look>("Attributes");
  const { data: item, error } = useRead<OneItem>(itemAddress(table, itemKey));
  useEscape(onClose);
  return (
    <aside class={`${OV_PANEL} ${PANEL}`} aria-label="Item">
      <div class="tw:flex tw:items-center tw:gap-2">
        <h2 class="tw:m-0 tw:text-[.95rem] tw:font-semibold">Item</h2>
        <span class={QUIET}>{item ? humanSize(item.size) : ""}</span>
        <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close the item" onClick={onClose}>
          <Icon of={X} alone />
        </button>
      </div>
      {error ? <SmallTrouble class={STATUS}>{error}</SmallTrouble> : null}
      {!item && !error ? <p class={QUIET}>Reading the item…</p> : null}
      {item ? (
        <>
          <Related table={table} item={item} />
          <div class="tw:flex tw:items-center tw:gap-2">
            <div class={SEG}>
              {LOOKS.map((each) => (
                <button key={each} type="button" class={look === each ? "aa-on" : ""} onClick={() => setLook(each)}>
                  {each}
                </button>
              ))}
            </div>
            <span class="tw:ml-auto" />
            <CopyButton text={item.json} label="Copy JSON" />
          </div>
          {look === "Code" ? <CodeTabs snippets={item.snippets} call={item.call} /> : null}
          {look === "JSON" ? (
            <div class={B_PRE}>
              <pre class={B_WRAP}>
                <JsonText text={item.json} />
              </pre>
            </div>
          ) : null}
          {look === "Attributes" ? (
            <dl class="tw:m-0">
              {item.fields.map((field) => (
                <Field key={field.name} field={field} expires={field.name === ttlAttribute} />
              ))}
            </dl>
          ) : null}
        </>
      ) : null}
    </aside>
  );
}
