/**
 * What a file defines, as VS Code's Outline: a line per function, class, method and state under the symbol of its kind,
 * inside what holds it. A click goes to its line.
 */

import type { IconType } from "react-icons";
import { VscSymbolClass, VscSymbolEvent, VscSymbolMethod } from "react-icons/vsc";
import type { OutlineItem, OutlineKind } from "../../code/outline";
import { QUIET } from "../look";
import { Codicon } from "./codicons";

const LIST = [
  "aa-cm-outline tw:m-0 tw:p-0 tw:list-none tw:[font:13px_var(--sans)] tw:[&_button]:flex tw:[&_button]:w-full",
  "tw:[&_button]:items-center tw:[&_button]:gap-1.5 tw:[&_button]:h-5.5 tw:[&_button]:py-0 tw:[&_button]:pr-3",
  "tw:[&_button]:border-0 tw:[&_button]:[background:none] tw:[&_button]:text-ink tw:[&_button]:[font:inherit]",
  "tw:[&_button]:text-left tw:[&_button]:cursor-pointer tw:[&_button:hover]:bg-paper-2",
].join(" ");
const EDGE_PX = 20;
const INDENT_PX = 12;

const METHOD = "tw:[color:var(--code-keyword)]";
const SYMBOLS: Record<OutlineKind, { drawing: IconType; colour: string }> = {
  function: { drawing: VscSymbolMethod, colour: METHOD },
  method: { drawing: VscSymbolMethod, colour: METHOD },
  class: { drawing: VscSymbolClass, colour: "tw:text-warn" },
  state: { drawing: VscSymbolEvent, colour: "tw:text-warn" },
};

export function Outline({ items, onLine }: { items: OutlineItem[]; onLine: (line: number) => void }) {
  if (!items.length) {
    return <p class={`${QUIET} tw:m-0 tw:px-5`}>Nothing is defined in this file: no functions, classes or states.</p>;
  }
  return (
    <ul class={LIST} aria-label="What this file defines">
      {items.map(({ name, kind, line, depth }) => (
        <li key={`${line}:${name}`}>
          <button
            type="button"
            style={{ paddingLeft: `${EDGE_PX + depth * INDENT_PX}px` }}
            title={`${name}: ${kind}, line ${line}`}
            onClick={() => onLine(line)}
          >
            <span class={SYMBOLS[kind].colour}>
              <Codicon of={SYMBOLS[kind].drawing} />
            </span>
            <span class="tw:min-w-0 tw:truncate">{name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
