/**
 * A snippet to copy, as a small window: a strip on top that says what runs it (the AWS CLI beside AWS's mark, the
 * terminal, Python, JSON) with Copy, and the code under it whole, in Cascadia Code and in colour. A shell command starts
 * with a `$` that a selection leaves out.
 */

import type { LucideIcon } from "lucide-preact";
import { Braces, CodeXml, SquareTerminal } from "lucide-preact";
import { CopyButton } from "../blocks/actions";
import { isAwsCli, snippetLanguage } from "../lib/shell";
import { AwsMark } from "./AwsMark";
import { CodeText } from "./Coloured";
import { Icon } from "./Icon";

const CARD = [
  "aa-cc tw:min-w-0 tw:overflow-hidden tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-surface",
  "tw:shadow-page",
].join(" ");
const STRIP = [
  "aa-cc-strip tw:flex tw:items-center tw:justify-between tw:gap-2 tw:py-1 tw:pr-1.5 tw:pl-3 tw:border-b",
  "tw:border-b-line tw:bg-paper-2",
].join(" ");
const RUNS_IN = [
  "aa-cc-runs tw:inline-flex tw:items-center tw:gap-[7px] tw:text-muted tw:text-[.74rem] tw:font-medium",
  "tw:leading-[1.6]",
].join(" ");
const CODE = [
  "aa-cc-code tw:m-0 tw:max-h-72 tw:overflow-auto tw:py-2.5 tw:px-3 tw:text-ink tw:text-[.78rem] tw:leading-[1.65]",
  "tw:font-code tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere] tw:[scrollbar-width:thin]",
].join(" ");
const PROMPT = "aa-cc-prompt tw:text-accent tw:select-none";

const SHELL = "shell";
const AWS_CLI = "AWS CLI";

const LOOKS: Record<string, { label: string; icon: LucideIcon }> = {
  shell: { label: "Terminal", icon: SquareTerminal },
  python: { label: "Python", icon: CodeXml },
  json: { label: "JSON", icon: Braces },
};
const ANY_CODE = { label: "Code", icon: CodeXml };

function RunsIn({ code, language }: { code: string; language: string }) {
  if (language === SHELL && isAwsCli(code)) {
    return (
      <span class={RUNS_IN}>
        <AwsMark />
        {AWS_CLI}
      </span>
    );
  }
  const look = LOOKS[language] ?? ANY_CODE;
  return (
    <span class={RUNS_IN}>
      <Icon of={look.icon} />
      {look.label}
    </span>
  );
}

interface CodeCardProps {
  code: string;
  /** 'shell', 'python' or 'json'; read from the code when not given. */
  language?: string;
  /** Another part's name for it, for the tests and scripts that find it by one. */
  name?: string;
}

export function CodeCard({ code, language, name = "" }: CodeCardProps) {
  const written = language ?? snippetLanguage(code);
  const hasPrompt = written === SHELL && !code.startsWith("#");
  return (
    <div class={`${CARD} ${name}`}>
      <div class={STRIP}>
        <RunsIn code={code} language={written} />
        <CopyButton text={code} />
      </div>
      <pre class={CODE}>
        {hasPrompt ? <span class={PROMPT}>$ </span> : null}
        <CodeText text={code} language={written} />
      </pre>
    </div>
  );
}
