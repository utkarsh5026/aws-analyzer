/**
 * A read as code to copy, in the language picked: Python, the AWS CLI or JavaScript, and the notebook cell that shows the
 * same. The language stays picked across the table's pages, and for the next visit.
 */

import { signal } from "@preact/signals";
import type { Snippet } from "../../api/dynamodb";
import { CodeCard } from "../CodeCard";
import { QUIET, SEG } from "../look";

const LANGUAGE_KEY = "aa-ddb-language";
const NOTEBOOK = "Notebook";

function remembered(): string {
  try {
    return localStorage.getItem(LANGUAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

const picked = signal(remembered());

function pick(label: string): void {
  picked.value = label;
  try {
    localStorage.setItem(LANGUAGE_KEY, label);
  } catch {
    // A browser that keeps nothing forgets the language on the next visit.
  }
}

interface CodeTabsProps {
  snippets: Snippet[];
  /** The call that shows the same in a notebook cell; '' or missing for none. */
  call?: string;
  note?: string;
}

export function CodeTabs({ snippets, call = "", note = "" }: CodeTabsProps) {
  const offered = call ? [...snippets, { language: "python", label: NOTEBOOK, code: call }] : snippets;
  const shown = offered.find((each) => each.label === picked.value) ?? offered[0];
  if (!shown) return null;
  return (
    <div class="aa-ddb-snippets tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
      <div class="tw:flex tw:items-center tw:gap-3">
        <fieldset class={SEG} aria-label="Language">
          {offered.map((each) => (
            <button
              key={each.label}
              type="button"
              class={each === shown ? "aa-on" : ""}
              aria-pressed={each === shown}
              onClick={() => pick(each.label)}
            >
              {each.label}
            </button>
          ))}
        </fieldset>
        {note ? <span class={QUIET}>{note}</span> : null}
      </div>
      <CodeCard code={shown.code} language={shown.language} />
    </div>
  );
}
