/**
 * What a report's calls do on the page: a call to a command the page offers runs with a click (▶ Run), and any
 * other (an AWS CLI command, a command the page doesn't offer) is copied, ready for a notebook cell or a terminal.
 * The sentences the tool wrote are drawn from their parts, each call as one of those buttons and each amount of
 * money stressed: text only, never HTML.
 */

import { Check, Copy } from "lucide-preact";
import { type ComponentChildren, createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import { Icon } from "../ui/Icon";
import type { Action, Part } from "./types";

const COPIED_MS = 1500;

/** The commands a report's calls can run here, and what running one does (open its tab, or its command's page). */
export interface ReportActions {
  offered: Set<string>;
  run: (action: Action) => void;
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
      {copied ? (
        <>
          <Icon of={Check} />
          Copied
        </>
      ) : (
        <>
          <Icon of={Copy} />
          {label}
        </>
      )}
    </button>
  );
}

const PRESS_KEYS = new Set(["Enter", " "]);

interface PressableProps {
  label: string;
  className: string;
  onPress: () => void;
  children: ComponentChildren;
}

/**
 * Code in a sentence that acts as a button: a <span> rather than a <button>, so a long call wraps with the text
 * around it and the full stop after it stays on its line, focusable and pressed with Enter or Space.
 */
function PressableCode({ label, className, onPress, children }: PressableProps) {
  const pressed = (event: KeyboardEvent) => {
    if (!PRESS_KEYS.has(event.key)) return;
    event.preventDefault();
    onPress();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <button> can't wrap inside a sentence, which a long call must
    <span class={className} role="button" tabIndex={0} title={label} onClick={onPress} onKeyDown={pressed}>
      {children}
    </span>
  );
}

/** A call in a sentence: runs with a click when the page offers its command, else copies with one. */
export function CallChip({ action }: { action: Action }) {
  const { offered, run } = useContext(ActionsContext);
  const [copied, copy] = useCopied();
  if (isRunnable(action, offered)) {
    return (
      <PressableCode label={`Run ${action.call} here`} className="aa-call aa-call-run" onPress={() => run(action)}>
        {action.call}
      </PressableCode>
    );
  }
  const what = action.cli ? "this AWS CLI command" : "this call, for a notebook cell";
  return (
    <PressableCode label={`Copy ${what}`} className="aa-call" onPress={() => copy(action.call)}>
      {action.call}
      {copied ? (
        <span class="aa-call-copied">
          {" "}
          <Icon of={Check} alone />
        </span>
      ) : null}
    </PressableCode>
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
