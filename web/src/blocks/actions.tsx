/**
 * What a report's calls do on the page: a call to a command the page offers runs with a click (▶ Run), and any
 * other (an AWS CLI command, a command the page doesn't offer) is copied, ready for a notebook cell or a terminal.
 * The sentences the tool wrote are drawn from their parts, each call as one of those buttons and each amount of
 * money stressed: text only, never HTML.
 */

import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { Action, Part } from "./types";

const COPIED_MS = 1500;

/** The commands a report's calls can run here, and what running one does. */
export interface ReportActions {
  offered: Set<string>;
  run: (call: string) => void;
}

export const ActionsContext = createContext<ReportActions>({ offered: new Set(), run: () => undefined });

/** Whether a click on this call runs it here: a command the page offers, never an AWS CLI command. */
export function isRunnable(action: Action, offered: Set<string>): boolean {
  return !action.cli && action.command !== undefined && offered.has(action.command);
}

/** Copies `text` to the clipboard; false when the browser refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Whether a copy just happened, for a button that says "Copied" for a moment. */
function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (text: string) => {
    copyText(text).then(setCopied);
  };
  return [copied, copy];
}

/** A small button that copies `text`, saying "Copied" for a moment after. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, copy] = useCopied();
  return (
    <button class="aa-copy" type="button" title={`Copy ${text}`} onClick={() => copy(text)}>
      {copied ? "✓ Copied" : label}
    </button>
  );
}

/** A call in a sentence: runs with a click when the page offers its command, else copies with one. */
export function CallChip({ action }: { action: Action }) {
  const { offered, run } = useContext(ActionsContext);
  const [copied, copy] = useCopied();
  if (isRunnable(action, offered)) {
    return (
      <button
        class="aa-call aa-call-run"
        type="button"
        title={`Run ${action.call} here`}
        onClick={() => run(action.call)}
      >
        {action.call}
      </button>
    );
  }
  const what = action.cli ? "this AWS CLI command" : "this call, for a notebook cell";
  return (
    <button class="aa-call" type="button" title={`Copy ${what}`} onClick={() => copy(action.call)}>
      {action.call}
      {copied ? <span class="aa-call-copied"> ✓</span> : null}
    </button>
  );
}

function PartView({ part }: { part: Part }) {
  if ("call" in part) return <CallChip action={part.action} />;
  if ("money" in part) return <strong class="aa-money">{part.money}</strong>;
  return <>{part.text}</>;
}

/** A sentence the tool wrote, from its parts. */
export function Prose({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((part, index) => (
        <PartView key={index} part={part} />
      ))}
    </>
  );
}
