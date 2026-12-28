/**
 * Where a Python name is defined in a function's code and the lines that use it (.../code/symbol), for the Code tab
 * and its full-window editor: a box to type a name in, and the panel the address's symbol= opens, each definition and
 * use opening its file on that line.
 */

import { X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { SymbolPage } from "../../api/code";
import { functionOption } from "../../lib/codeWorkspace";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, QUIET, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { CloseWords } from "./CloseWords";
import { codeRoute, go, symbolAddress } from "./codeLinks";

const CODE_SYMBOLBOX = [
  "aa-code-symbolbox tw:flex tw:gap-1.5 tw:items-center tw:[&_input]:flex-1 tw:[&_input]:min-w-0",
  "tw:[&_input]:py-1.5 tw:[&_input]:px-[9px] tw:[&_input]:border tw:[&_input]:border-line-2",
  "tw:[&:is(html_*)_input]:rounded-lg tw:[&_input]:bg-surface tw:[&_input]:text-ink",
  "tw:[&_input]:[font:.84rem_var(--sans)] tw:[&_button]:py-[5px] tw:[&_button]:px-[11px]",
  "tw:[&_button]:border tw:[&_button]:border-line-2 tw:[&:is(html_*)_button]:rounded-lg",
  "tw:[&_button]:bg-paper tw:[&_button]:text-ink tw:[&_button]:[font:.82rem_var(--sans)]",
  "tw:[&_button]:cursor-pointer",
].join(" ");
const CODE_SYMBOL = [
  "aa-code-symbol tw:flex tw:flex-col tw:gap-1.5 tw:py-2.5 tw:px-3 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-paper tw:[&_header]:flex tw:[&_header]:justify-between",
  "tw:[&_header]:items-center tw:[&_h3]:m-0 tw:[&_h3]:text-[.9rem] tw:[&_h4]:m-0 tw:[&_h4]:text-[.9rem]",
].join(" ");
const CODE_DEF = [
  "aa-code-def tw:flex tw:flex-col tw:gap-0.5 tw:py-1 tw:px-1.5 tw:rounded-md tw:text-inherit",
  "tw:no-underline tw:text-[.8rem] tw:hover:bg-paper-2 tw:[&_code]:[font:.78rem_var(--mono)]",
  "tw:[&_code]:whitespace-pre-wrap tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const CODE_USES = [
  "aa-code-uses tw:[&_a]:flex tw:[&_a]:flex-col tw:[&_a]:gap-0.5 tw:[&_a]:py-1 tw:[&_a]:px-1.5",
  "tw:[&_a]:rounded-md tw:[&_a]:text-inherit tw:[&_a]:no-underline tw:[&_a]:text-[.8rem]",
  "tw:[&_a:hover]:bg-paper-2 tw:[&_code]:[font:.78rem_var(--mono)] tw:[&_code]:whitespace-pre-wrap",
  "tw:[&_code]:[overflow-wrap:anywhere] tw:m-0 tw:p-0 tw:list-none tw:max-h-[260px] tw:overflow-auto",
].join(" ");

/** A box to type a Python name in; Enter opens where it's defined and used. */
export function SymbolBox({ name, args }: { name: string; args: Record<string, string> }) {
  const [text, setText] = useState(args.symbol ?? "");
  useEffect(() => setText(args.symbol ?? ""), [args.symbol]);
  const submit = (event: Event) => {
    event.preventDefault();
    go(codeRoute(name, args, { symbol: text.trim() }));
  };
  return (
    <form class={CODE_SYMBOLBOX} onSubmit={submit}>
      <input
        type="search"
        placeholder="Find a Python name: load_orders, Orders.save"
        aria-label="Find where a Python name is defined and used"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit">Find</button>
    </form>
  );
}

interface SymbolPanelProps {
  name: string;
  /** The function whose code it's looked up in; the page's own when it isn't said. */
  of?: string;
  args: Record<string, string>;
  closesOnEscape?: boolean;
}

function closeNothing(): void {}

/** Where the address's symbol= is defined and used; Esc closes it unless the editor around it handles Esc. */
export function SymbolPanel({ name, of = name, args, closesOnEscape = true }: SymbolPanelProps) {
  const symbol = args.symbol ?? "";
  const read = useRead<SymbolPage>(symbolAddress(of, symbol));
  const close = () => go(codeRoute(name, args, { symbol: "", symbolfn: "" }));
  useEscape(closesOnEscape ? close : closeNothing);
  const page = read.data;
  const at = (file: string, line: number) =>
    codeRoute(name, args, { file, line: String(line), fn: functionOption(name, of) });
  return (
    <section class={CODE_SYMBOL} aria-label={`Where ${symbol} is defined and used`}>
      <header>
        <h3>
          Where <code>{symbol}</code> is defined and used
        </h3>
        <button type="button" class={GHOST} onClick={close} aria-label="Close">
          <Icon of={X} alone />
        </button>
      </header>
      {read.reading && !page ? <p class={QUIET}>Reading its Python files…</p> : null}
      {read.error ? <SmallTrouble class={STATUS}>{read.error}</SmallTrouble> : null}
      {page?.note ? <p class={B_NOTE}>{page.note}</p> : null}
      {page && !page.note && !page.definitions.length ? (
        <p class={QUIET}>{`Not defined in its own code: it comes from a library or Python itself.`}</p>
      ) : null}
      {page ? <CloseWords words={page.did_you_mean} to={(word) => codeRoute(name, args, { symbol: word })} /> : null}
      {page?.definitions.map((definition) => (
        <a key={`${definition.file}:${definition.line}`} class={CODE_DEF} href={at(definition.file, definition.line)}>
          <span class={QUIET}>{`${definition.kind} · ${definition.file}:${definition.line}`}</span>
          <code>{definition.signature}</code>
          {definition.doc ? <span>{definition.doc}</span> : null}
        </a>
      ))}
      {page?.uses.length ? (
        <>
          <h4>{`Used ${page.total_uses.toLocaleString("en-US")} time${page.total_uses === 1 ? "" : "s"}`}</h4>
          <ul class={CODE_USES}>
            {page.uses.map((use) => (
              <li key={`${use.file}:${use.line}:${use.kind}`}>
                <a href={at(use.file, use.line)}>
                  <span class={QUIET}>{`${use.file}:${use.line} · ${use.kind} in ${use.within}`}</span>
                  <code>{use.text.trim()}</code>
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
