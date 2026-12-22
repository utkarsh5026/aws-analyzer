/**
 * One attribute beside the grid: how many items have it, its types, the values it takes (each a link to those items)
 * or examples of them, and links to its odd items: the ones holding another type, and the ones without it.
 */

import { ArrowRight, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { SchemaAttribute, SchemaPage } from "../../api/dynamodb";
import { itemsRoute, NO_QUERY } from "../../lib/tablePage";
import { CUT_MARK, distinctWords, isMixed, oddItemLinks, shareWords } from "../../lib/tableSchema";
import { Icon } from "../Icon";
import { GHOST, LABEL, OV_PANEL } from "../look";
import { useEscape } from "../useEscape";

const PERCENT = 100;
const EMPTY_TEXT = "(empty text)";
const PANEL = [
  "aa-ddb-attr-panel tw:sticky tw:top-[calc(var(--bar)_+_52px)] tw:flex tw:flex-col tw:gap-4 tw:min-w-0",
  "tw:max-h-[calc(100vh_-_var(--bar)_-_72px)] tw:overflow-y-auto",
  "tw:motion-safe:[animation:aa-rise_.3s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");
const VALUE = [
  "aa-ddb-value-row tw:relative tw:flex tw:justify-between tw:gap-3 tw:py-1 tw:px-2 tw:rounded-md tw:overflow-hidden",
  "tw:text-[.82rem] tw:no-underline tw:text-ink! tw:[&:is(a):hover]:[outline:1px_solid_var(--accent)]",
].join(" ");
const VALUE_FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:[transform-origin:left]",
  "tw:bg-[color-mix(in_srgb,var(--accent)_20%,var(--surface))]",
  "tw:motion-safe:[animation:aa-grow-right_.6s_cubic-bezier(.2,.7,.2,1)_both]",
].join(" ");

/** The Items tab on the items holding a value, or null for one shown cut short, empty or as something but itself. */
function valueRoute(table: string, attribute: SchemaAttribute, text: string): string | null {
  if (text === EMPTY_TEXT || text.endsWith(CUT_MARK)) return null;
  const isText = attribute.types.length === 1 && attribute.types[0]?.code === "S";
  const value = isText ? `'${text}'` : text;
  return itemsRoute(table, { ...NO_QUERY, filters: [{ attribute: attribute.path, op: "=", value }] });
}

function ValueRow({ table, attribute, at }: { table: string; attribute: SchemaAttribute; at: number }) {
  const value = attribute.values[at];
  if (!value) return null;
  const share = value.items / attribute.items;
  const href = valueRoute(table, attribute, value.text);
  const face = (
    <>
      <i class={VALUE_FILL} style={{ width: `${share * PERCENT}%` }} />
      <span class="tw:relative tw:font-mono tw:truncate" title={value.text}>
        {value.text}
      </span>
      <span class="tw:relative tw:text-muted tw:whitespace-nowrap">
        {`${value.items.toLocaleString("en-US")} · ${shareWords(share)}`}
      </span>
    </>
  );
  return (
    <li>
      {href ? (
        <a class={VALUE} href={href} title="See the items that hold it">
          {face}
        </a>
      ) : (
        <span class={VALUE}>{face}</span>
      )}
    </li>
  );
}

function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section>
      <h3 class={`${LABEL} tw:mb-1.5!`}>{title}</h3>
      {children}
    </section>
  );
}

function Values({ table, attribute }: { table: string; attribute: SchemaAttribute }) {
  const { values, examples, distinct } = attribute;
  if (!values.length)
    return (
      <Part title="Examples">
        <ul class="tw:m-0 tw:p-0 tw:list-none tw:font-mono tw:text-[.8rem] tw:[&_li]:py-0.5 tw:[&_li]:[overflow-wrap:anywhere]">
          {examples.map((example) => (
            <li key={example}>{example}</li>
          ))}
        </ul>
      </Part>
    );
  const others = distinct - values.length;
  return (
    <Part title={others > 0 ? "Its commonest values" : "Its values"}>
      <ul class="tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:p-0 tw:list-none">
        {values.map((_, at) => (
          <ValueRow key={at} table={table} attribute={attribute} at={at} />
        ))}
      </ul>
      {others > 0 ? (
        <p class="tw:mt-1.5 tw:mb-0 tw:text-muted tw:text-[.78rem]">{`and ${others.toLocaleString("en-US")} more`}</p>
      ) : null}
    </Part>
  );
}

function Types({ attribute }: { attribute: SchemaAttribute }) {
  return (
    <Part title="Types">
      <ul class="tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]">
        {attribute.types.map((type) => (
          <li key={type.code} class="tw:flex tw:justify-between tw:gap-3 tw:py-0.5">
            <span>{type.name}</span>
            <span class="tw:text-muted">{`${type.items.toLocaleString("en-US")} item${type.items === 1 ? "" : "s"}`}</span>
          </li>
        ))}
      </ul>
      {isMixed(attribute) ? (
        <p class="tw:mt-1.5 tw:mb-0 tw:text-warn tw:text-[.8rem]">
          A filter matches one type only, so it skips the items holding the other.
        </p>
      ) : null}
    </Part>
  );
}

function OddItems({ table, page, attribute }: { table: string; page: SchemaPage; attribute: SchemaAttribute }) {
  const links = oddItemLinks(table, attribute, page.kinds);
  if (!links.length) return null;
  return (
    <Part title="Look at the items">
      <ul class="aa-ddb-odd tw:flex tw:flex-col tw:gap-1 tw:m-0 tw:p-0 tw:list-none tw:text-[.84rem]">
        {links.map((link) => (
          <li key={link.href}>
            <a class="tw:inline-flex tw:items-center tw:gap-1 tw:font-medium" href={link.href}>
              {link.label}
              <Icon of={ArrowRight} size={13} />
            </a>
          </li>
        ))}
      </ul>
    </Part>
  );
}

interface PanelProps {
  table: string;
  page: SchemaPage;
  attribute: SchemaAttribute;
  onClose: () => void;
}

/** The open attribute. Esc or the ✕ closes it. */
export function AttributePanel({ table, page, attribute, onClose }: PanelProps) {
  useEscape(onClose);
  const held = `${attribute.items.toLocaleString("en-US")} of ${page.sampled.toLocaleString("en-US")} items`;
  const facts = [`In ${held}`, distinctWords(attribute), attribute.span].filter(Boolean).join(" · ");
  return (
    <aside class={`${OV_PANEL} ${PANEL}`} aria-label="Attribute">
      <div>
        <div class="tw:flex tw:items-start tw:gap-2">
          <h2 class="tw:m-0 tw:font-mono tw:text-[.95rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
            {attribute.path}
          </h2>
          <button type="button" class={`${GHOST} tw:ml-auto`} aria-label="Close the attribute" onClick={onClose}>
            <Icon of={X} alone />
          </button>
        </div>
        <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.82rem]">{facts}</p>
      </div>
      <Types attribute={attribute} />
      <Values table={table} attribute={attribute} />
      <OddItems table={table} page={page} attribute={attribute} />
    </aside>
  );
}
