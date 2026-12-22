/**
 * The Agent page before the first question, plain and to the point: a line saying which model answers, what it reads
 * (each service's badge, as its tool calls show them) and where, a question, the box, then the questions it answers
 * well (a row each, the badges of the services it reads on the right)
 * and the commands every service shares (a click runs one across everything it reads), and one sentence on what it
 * never does.
 */

import type { ComponentChildren } from "preact";
import type { AgentCommandInfo, AgentSetup, Suggestion } from "../../api/agent";
import { servicesWords } from "../../lib/agent";
import { RegionTag } from "../RegionPicker";
import { Scene } from "../scenes/Scene";
import { AgentMark, ServiceBadges } from "./parts";

const START = "aa-ag-start tw:w-full tw:max-w-[760px] tw:mx-auto tw:pt-[clamp(8px,5vh,56px)] tw:pb-10";
const META = "aa-ag-meta tw:flex tw:flex-col tw:items-start tw:gap-1.5 tw:text-[.84rem] tw:text-muted";
const TITLE = [
  "aa-ag-title tw:m-0 tw:mb-5 tw:text-ink tw:text-[1.7rem] tw:font-semibold tw:leading-[1.25]",
  "tw:[letter-spacing:-.01em]",
].join(" ");
const LABEL = "tw:m-0 tw:mt-10 tw:mb-1.5 tw:text-[.8rem] tw:font-medium tw:text-muted";
const ROW = [
  "aa-ag-suggestion tw:flex tw:items-baseline tw:gap-4 tw:w-full tw:py-2.5 tw:px-1 tw:text-left tw:border-0",
  "tw:border-b tw:border-solid tw:border-line tw:[background:none] tw:cursor-pointer",
  "tw:[&:is(html_*)]:[font:inherit] tw:[&:is(html_*)]:text-ink tw:hover:bg-paper",
  "tw:[&:hover_.aa-ag-q]:text-accent-deep tw:[transition:background-color_.12s] tw:motion-reduce:[transition:none]",
].join(" ");
const COMMAND = [
  "aa-ag-command tw:contents tw:cursor-pointer tw:[&:is(html_*)]:[font:inherit]",
  "tw:[&_code]:font-mono tw:[&_code]:text-[.85rem] tw:[&_code]:text-accent-deep tw:[&:hover_code]:underline",
].join(" ");

function names(titles: string[]): string {
  if (titles.length < 2) return titles.join("");
  return `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}`;
}

/** The questions worth starting with, a row each. */
function Suggestions({ suggestions, onPick }: { suggestions: Suggestion[]; onPick: (s: Suggestion) => void }) {
  if (!suggestions.length) return null;
  return (
    <>
      <p class={LABEL}>Questions it answers well</p>
      <div class="aa-ag-suggestions tw:border-t tw:border-line">
        {suggestions.map((suggestion) => (
          <button key={suggestion.question} type="button" class={ROW} onClick={() => onPick(suggestion)}>
            <span class="aa-ag-q tw:flex-1 tw:text-[.96rem]">{suggestion.question}</span>
            <span class="tw:flex-none tw:self-center" title={servicesWords(suggestion.services)}>
              <ServiceBadges codes={suggestion.services} size={16} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

/** The commands every service shares: how each is typed and what it gives, a click running it. */
function Commands({ commands, onCommand }: { commands: AgentCommandInfo[]; onCommand: (c: AgentCommandInfo) => void }) {
  const shared = commands.filter((command) => command.shared);
  if (!shared.length) return null;
  const others = commands.length - shared.length;
  return (
    <>
      <p class={LABEL}>Or run a check</p>
      <div class="aa-ag-commands tw:grid tw:grid-cols-[120px_minmax(0,1fr)] tw:gap-x-4 tw:gap-y-1.5 tw:text-[.9rem]">
        {shared.map((command) => (
          <button
            key={command.name}
            type="button"
            class={COMMAND}
            title={`${command.about} Across every service it reads.`}
            onClick={() => onCommand(command)}
          >
            <code class="tw:text-left">/{command.name}</code>
            <span class="tw:text-left tw:text-muted">{command.about}</span>
          </button>
        ))}
        {others > 0 ? (
          <>
            <span class="tw:text-muted tw:text-[.85rem]">+{others} more</span>
            <span class="tw:text-muted">
              type <kbd class="tw:font-mono">/</kbd> in the box, or open one from a service's side for the thing you
              have open
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}

/**
 * The empty conversation: what answers and reads (`model`, the model's line, or `panel` to change it), the box
 * (`composer`), the questions and the checks.
 */
export function Start({
  setup,
  composer,
  model,
  panel,
  onPick,
  onCommand,
}: {
  setup: AgentSetup;
  composer: ComponentChildren;
  model: ComponentChildren;
  panel: ComponentChildren;
  onPick: (suggestion: Suggestion) => void;
  onCommand: (command: AgentCommandInfo) => void;
}) {
  const reads = setup.toolkits.filter((toolkit) => toolkit.services.length).map((toolkit) => toolkit.title);
  return (
    <section class={START}>
      <div class={META}>
        {model}
        <span class="tw:inline-flex tw:flex-wrap tw:items-center tw:gap-x-1.5">
          <ServiceBadges codes={setup.toolkits.flatMap((toolkit) => toolkit.services)} size={16} />
          <span class="tw:ml-1">
            Reads {names(reads) || "your account"} in {setup.region ? <RegionTag code={setup.region} /> : "your region"}{" "}
            · read-only
          </span>
        </span>
      </div>
      {panel ? <div class="tw:mt-5">{panel}</div> : null}
      <div class="tw:mt-9">
        <Scene service="agent" />
      </div>
      <div class="tw:flex tw:items-center tw:gap-3.5 tw:mt-4 tw:mb-5">
        <AgentMark size={40} />
        <h1 class={`${TITLE} tw:[&]:mb-0`}>What do you want to know about this account?</h1>
      </div>
      {composer}
      <Suggestions suggestions={setup.suggestions} onPick={onPick} />
      <Commands commands={setup.commands} onCommand={onCommand} />
      <p class="tw:m-0 tw:mt-12 tw:max-w-[58ch] tw:text-[.82rem] tw:leading-[1.6] tw:text-muted">
        It only reads: every AWS call goes through a guard that refuses anything but Get, List and Describe. Each fact
        in an answer links to the call it came from, and is checked against what that call returned.
      </p>
    </section>
  );
}
