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
import { shortCommand } from "./findingParts";
import type { Action, Part } from "./types";

const COPY = [
  "aa-copy tw:[:where(&)]:[font-family:inherit] tw:py-0 tw:px-2 tw:border tw:border-line-2 tw:rounded-[5px] tw:bg-surface tw:text-muted",
  "tw:text-[.75rem] tw:leading-[1.6] tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent",
  "tw:[.aa-b-pre_&]:absolute tw:[.aa-b-pre_&]:top-1.5 tw:[.aa-b-pre_&]:right-1.5",
  "tw:motion-safe:[:where(&)]:[transition:border-color_.12s_ease,color_.12s_ease]",
  "tw:[.aa-log-actions_&:is(html_*)]:[border-color:var(--log-rule)]",
  "tw:[.aa-log-actions_&]:[background:transparent]",
  "tw:[.aa-log-actions_&:is(html_*)]:[color:var(--log-ink)] tw:[.aa-s3-code_&]:absolute",
  "tw:[.aa-s3-code_&]:top-1.5 tw:[.aa-s3-code_&]:right-1.5 tw:[.aa-s3-drow_>_dd_>_&]:flex-none",
  "tw:[.aa-s3-drow_>_dd_>_&]:inline-flex tw:[.aa-s3-drow_>_dd_>_&]:items-center",
  "tw:[.aa-s3-drow_>_dd_>_&]:justify-center tw:[.aa-s3-drow_>_dd_>_&]:w-6",
  "tw:[.aa-s3-drow_>_dd_>_&]:h-5.5 tw:[.aa-s3-drow_>_dd_>_&]:p-0",
  "tw:[.aa-s3-drow_>_dd_>_&]:border-transparent tw:[.aa-s3-drow_>_dd_>_&]:[background:none]",
  "tw:[.aa-s3-drow_>_dd_>_&]:opacity-70 tw:[.aa-s3-drow:hover_>_dd_>_&]:border-line-2",
  "tw:[.aa-s3-drow:hover_>_dd_>_&]:opacity-100 tw:[.aa-s3-drow_>_dd_>_&:focus-visible]:border-line-2",
  "tw:[.aa-s3-drow_>_dd_>_&:focus-visible]:opacity-100 tw:[.aa-md-code>&]:absolute",
  "tw:[.aa-md-code>&]:top-1.5 tw:[.aa-md-code>&]:right-1.5 tw:[.aa-md-lang_+_&_+_pre]:pt-6",
  "tw:[.aa-bk-pre_&]:absolute tw:[.aa-bk-pre_&]:top-1.5 tw:[.aa-bk-pre_&]:right-1.5",
].join(" ");
const CALL = [
  "aa-call tw:py-[1px] tw:px-[5px] tw:border tw:border-line tw:rounded-[5px] tw:bg-paper",
  "tw:text-accent-deep tw:leading-[1.7] tw:[overflow-wrap:anywhere] tw:[cursor:copy]",
  "tw:[-webkit-box-decoration-break:clone] tw:[box-decoration-break:clone] tw:hover:border-accent",
  "tw:motion-safe:[:where(&)]:[transition:border-color_.12s_ease,color_.12s_ease]",
].join(" ");

const COPIED_MS = 1500;

/** The commands a report's calls can run here, and what running one does (open its tab, or its command's page). */
export interface ReportActions {
  offered: Set<string>;
  run: (action: Action) => void;
  /** Each offered command's few plain words ('Errors by cause'), for a button that runs it. */
  titles?: Map<string, string>;
  /** The page a call opens (table_info('orders') -> the table's), or null for one that has none. */
  pageFor?: (action: Action) => string | null;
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
export function useCopied(): [boolean, (text: string) => void] {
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
    <button class={COPY} type="button" title={`Copy ${text}`} onClick={() => copy(text)}>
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
export function CallChip({ action, shown }: { action: Action; shown?: string | undefined }) {
  const { offered, run } = useContext(ActionsContext);
  const [copied, copy] = useCopied();
  if (isRunnable(action, offered)) {
    return (
      <PressableCode
        label={`Run ${action.call} here`}
        className={`${CALL} aa-call-run tw:[&]:cursor-pointer`}
        onPress={() => run(action)}
      >
        {action.call}
      </PressableCode>
    );
  }
  const what = action.cli ? "this AWS CLI command" : "this call, for a notebook cell";
  return (
    <PressableCode label={`Copy ${what}`} className={CALL} onPress={() => copy(action.call)}>
      {shown ?? action.call}
      {copied ? (
        <span class="aa-call-copied tw:text-ok">
          {" "}
          <Icon of={Check} alone />
        </span>
      ) : null}
    </PressableCode>
  );
}

function PartView({ part, shortCli }: { part: Part; shortCli: boolean }) {
  if ("call" in part) {
    const shown = shortCli && part.action.cli ? shortCommand(part.call) : undefined;
    return <CallChip action={part.action} shown={shown} />;
  }
  if ("money" in part) return <strong class="aa-money tw:text-ink tw:font-semibold">{part.money}</strong>;
  return <>{part.text}</>;
}

/**
 * A sentence the tool wrote, from its parts. `shortCli` shortens each AWS CLI command to its first words, for a
 * sentence whose commands are drawn whole under it (a finding's); a click still copies the whole command.
 */
export function Prose({ parts, shortCli = false }: { parts: Part[]; shortCli?: boolean }) {
  return (
    <>
      {parts.map((part, index) => (
        <PartView key={index} part={part} shortCli={shortCli} />
      ))}
    </>
  );
}
