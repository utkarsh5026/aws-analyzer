/**
 * Where a Python name is defined in a function's code and the lines that use it (.../code/symbol), for the Code tab
 * and its full-window editor: a box to type a name in, and the panel the address's symbol= opens, each definition and
 * use opening its file on that line.
 */

import { X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { SymbolPage } from "../../api/code";
import { Icon } from "../Icon";
import { useEscape } from "../useEscape";
import { useRead } from "../useRead";
import { codeRoute, go, symbolAddress } from "./codeLinks";

/** A box to type a Python name in; Enter opens where it's defined and used. */
export function SymbolBox({ name, args }: { name: string; args: Record<string, string> }) {
  const [text, setText] = useState(args.symbol ?? "");
  useEffect(() => setText(args.symbol ?? ""), [args.symbol]);
  const submit = (event: Event) => {
    event.preventDefault();
    go(codeRoute(name, args, { symbol: text.trim() }));
  };
  return (
    <form class="aa-code-symbolbox" onSubmit={submit}>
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
  args: Record<string, string>;
  closesOnEscape?: boolean;
}

function closeNothing(): void {}

/** Where the address's symbol= is defined and used; Esc closes it unless the editor around it handles Esc. */
export function SymbolPanel({ name, args, closesOnEscape = true }: SymbolPanelProps) {
  const symbol = args.symbol ?? "";
  const read = useRead<SymbolPage>(symbolAddress(name, symbol));
  const close = () => go(codeRoute(name, args, { symbol: "" }));
  useEscape(closesOnEscape ? close : closeNothing);
  const page = read.data;
  const at = (file: string, line: number) => codeRoute(name, args, { file, line: String(line) });
  return (
    <section class="aa-code-symbol" aria-label={`Where ${symbol} is defined and used`}>
      <header>
        <h3>
          Where <code>{symbol}</code> is defined and used
        </h3>
        <button type="button" class="aa-ghost" onClick={close} aria-label="Close">
          <Icon of={X} alone />
        </button>
      </header>
      {read.reading && !page ? <p class="aa-quiet">Reading its Python files…</p> : null}
      {read.error ? <p class="aa-status aa-bad">{read.error}</p> : null}
      {page?.note ? <p class="aa-b-note">{page.note}</p> : null}
      {page && !page.note && !page.definitions.length ? (
        <p class="aa-quiet">{`Not defined in its own code: it comes from a library or Python itself.`}</p>
      ) : null}
      {page?.definitions.map((definition) => (
        <a
          key={`${definition.file}:${definition.line}`}
          class="aa-code-def"
          href={at(definition.file, definition.line)}
        >
          <span class="aa-quiet">{`${definition.kind} · ${definition.file}:${definition.line}`}</span>
          <code>{definition.signature}</code>
          {definition.doc ? <span>{definition.doc}</span> : null}
        </a>
      ))}
      {page?.uses.length ? (
        <>
          <h4>{`Used ${page.total_uses.toLocaleString("en-US")} time${page.total_uses === 1 ? "" : "s"}`}</h4>
          <ul class="aa-code-uses">
            {page.uses.map((use) => (
              <li key={`${use.file}:${use.line}:${use.kind}`}>
                <a href={at(use.file, use.line)}>
                  <span class="aa-quiet">{`${use.file}:${use.line} · ${use.kind} in ${use.within}`}</span>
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
