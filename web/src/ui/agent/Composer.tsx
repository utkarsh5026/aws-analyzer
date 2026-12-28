/**
 * Where a question is typed: a box that grows with what's typed, Enter sends (Shift+Enter starts a new line), and a
 * round button that sends, or stops the agent while it works. `large` is the hero's, front and centre on an empty
 * conversation; the other sits under the conversation. `model` is the button beside Send that names the model and
 * changes it (ModelMenu.tsx). A / opens the list of the agent's commands: ↑ ↓ move through
 * it, Enter or Tab puts the one picked in the box, Esc closes it; under the box, a command typed says what it does,
 * how it's typed and, with a scope, the thing it runs on. After an answer, the empty box shows the question picked of
 * the ones it offers to ask next (`followUps`, `active`) in grey: Tab or → takes it, ↑ ↓ pick another (lib/followUps).
 * With `files`, an @ opens the list of them (MentionMenu.tsx), and the ones named are listed under the box.
 */

import { ArrowUp, Square, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { AgentCommandInfo, CommandScope } from "../../api/agent";
import type { PageFile } from "../../api/code";
import { commandUsage, completed, namedCommand, slashMatches } from "../../lib/agentCommands";
import { isSendKey } from "../../lib/chat";
import { followUpKey, pickedFollowUp } from "../../lib/followUps";
import { mentionsIn, mentionWords } from "../../lib/mentions";
import { MENTION_MENU_ID, MentionMenu, useMentions } from "./MentionMenu";

const BOX = [
  "aa-ag-composer tw:relative tw:flex tw:items-end tw:gap-2.5 tw:w-full tw:border tw:border-line-2 tw:bg-surface",
  "tw:[transition:border-color_.15s_ease,box-shadow_.2s_ease] tw:motion-reduce:[transition:none]",
  "tw:focus-within:border-accent",
  "tw:focus-within:[box-shadow:0_0_0_3px_color-mix(in_srgb,var(--accent)_12%,transparent)]",
  "tw:[&.aa-large]:rounded-xl tw:[&.aa-large]:p-2.5 tw:[&.aa-large]:pl-4",
  "tw:[&:not(.aa-large)]:rounded-xl tw:[&:not(.aa-large)]:py-2 tw:[&:not(.aa-large)]:pr-2 tw:[&:not(.aa-large)]:pl-4",
  "tw:[&.aa-compact:is(html_*)]:py-1 tw:[&.aa-compact:is(html_*)]:pr-1 tw:[&.aa-compact:is(html_*)]:pl-2.5",
  "tw:[&.aa-compact:is(html_*)]:rounded-[10px] tw:[&.aa-compact]:gap-2",
  "tw:[&.aa-stacked]:flex-wrap tw:[&.aa-stacked]:gap-y-2 tw:[&.aa-stacked:is(html_*)]:p-2.5",
].join(" ");
const AREA = [
  "aa-ag-input tw:flex-1 tw:min-w-0 tw:resize-none tw:border-0 tw:[background:none] tw:py-1.5 tw:px-0",
  "tw:[&:is(html_*)]:text-ink tw:[&:is(html_*)]:leading-[1.5] tw:[&:is(html_*):focus-visible]:[outline:none]",
  "tw:[&:is(html_*)]:[font-family:var(--sans)] tw:[&:is(html_*)]:text-[.98rem]",
  "tw:[.aa-large_&]:text-[1.05rem] tw:[.aa-large_&]:min-h-12 tw:max-h-[40vh]",
  "tw:placeholder:text-muted tw:placeholder:opacity-80",
  "tw:[.aa-compact_&:is(html_*)]:text-[13.5px] tw:[.aa-compact_&]:py-1",
].join(" ");
const SEND = [
  "aa-ag-send tw:grid tw:place-items-center tw:flex-none tw:rounded-lg tw:border-0 tw:cursor-pointer",
  "tw:bg-accent tw:text-surface tw:[transition:transform_.12s_ease,background-color_.12s_ease,opacity_.12s]",
  "tw:hover:bg-accent-deep tw:active:scale-95 tw:disabled:opacity-35 tw:disabled:cursor-default",
  "tw:disabled:active:scale-100 tw:[.aa-large_&]:w-10 tw:[.aa-large_&]:h-10 tw:w-9 tw:h-9",
  "tw:[.aa-compact_&]:w-7 tw:[.aa-compact_&]:h-7 tw:[&.aa-stop]:bg-ink tw:motion-reduce:[transition:none]",
].join(" ");
const FIELD = [
  "aa-ag-field tw:relative tw:flex tw:flex-1 tw:min-w-0 tw:[.aa-stacked_&]:basis-full tw:[.aa-stacked_&]:px-1",
].join(" ");
const GHOST = [
  "aa-ag-ghost tw:absolute tw:inset-x-0 tw:top-0 tw:py-1.5 tw:pointer-events-none tw:truncate tw:text-muted",
  "tw:leading-[1.5] tw:text-[.98rem] tw:[.aa-large_&]:text-[1.05rem]",
  "tw:[.aa-compact_&]:text-[13.5px] tw:[.aa-compact_&]:py-1",
].join(" ");
const KEY = [
  "aa-ag-key tw:inline-block tw:ml-2 tw:py-0 tw:px-1.5 tw:rounded tw:border tw:border-solid tw:border-line-2",
  "tw:bg-paper tw:font-mono tw:text-[.72rem] tw:[vertical-align:.1em]",
].join(" ");
const LINE_HEIGHT_ROOM = 2;
const MENU_ID = "aa-ag-commands";

const MENU = [
  "aa-ag-menu tw:absolute tw:left-0 tw:right-0 tw:bottom-[calc(100%_+_8px)] tw:z-10 tw:m-0 tw:p-1.5 tw:list-none",
  "tw:max-h-[320px] tw:overflow-y-auto tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface",
  "tw:[box-shadow:0_18px_40px_-18px_rgba(20,32,28,.4)]",
].join(" ");
const OPTION = [
  "aa-ag-option tw:flex tw:items-baseline tw:gap-3 tw:py-1.5 tw:px-2.5 tw:rounded-lg tw:cursor-pointer",
  "tw:[&[aria-selected='true']]:bg-accent-soft",
].join(" ");
const OPTION_NAME = "tw:flex-none tw:font-mono tw:text-[.85rem] tw:text-accent-deep";
const OPTION_ABOUT = "tw:flex-1 tw:min-w-0 tw:text-muted tw:text-[.82rem] tw:truncate";
const HINT = [
  "aa-ag-hint tw:flex tw:items-center tw:flex-wrap tw:gap-x-2 tw:gap-y-1 tw:mt-2 tw:mb-0 tw:px-1 tw:text-muted",
  "tw:text-[.8rem] tw:[&_code]:font-mono tw:[&_code]:text-ink",
].join(" ");
const SCOPE = [
  "aa-ag-scope tw:inline-flex tw:items-center tw:gap-1 tw:py-[1px] tw:pl-2 tw:pr-1 tw:rounded-sm",
  "tw:border tw:border-line-2 tw:bg-paper-2 tw:text-ink",
].join(" ");
const SCOPE_CLEAR = [
  "tw:grid tw:place-items-center tw:w-4 tw:h-4 tw:p-0 tw:border-0 tw:rounded-full tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink",
].join(" ");

/** One line of the / list: how the command is typed, its title and what it gives. */
function CommandOption({
  command,
  isPicked,
  service,
  onPick,
}: {
  command: AgentCommandInfo;
  isPicked: boolean;
  service: string;
  onPick: (command: AgentCommandInfo) => void;
}) {
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the box (aria-activedescendant)
    <li
      id={`${MENU_ID}-${command.name}`}
      class={OPTION}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the commands' listbox
      role="option"
      aria-selected={isPicked}
      onMouseDown={(event) => {
        event.preventDefault();
        onPick(command);
      }}
    >
      <span class={OPTION_NAME}>{commandUsage(command, service)}</span>
      <span class={OPTION_ABOUT}>
        <strong class="tw:text-ink tw:font-medium">{command.title}</strong> · {command.about}
      </span>
    </li>
  );
}

/** The / list: the commands for what's typed, the one picked marked. */
function CommandMenu({
  matches,
  picked,
  service,
  onPick,
}: {
  matches: AgentCommandInfo[];
  picked: number;
  service: string;
  onPick: (command: AgentCommandInfo) => void;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the box's list of commands
    <ul class={MENU} id={MENU_ID} role="listbox" aria-label="The agent's commands">
      {matches.map((command, index) => (
        <CommandOption
          key={command.name}
          command={command}
          isPicked={index === picked}
          service={service}
          onPick={onPick}
        />
      ))}
    </ul>
  );
}

/** Under the box: what the command typed does, and the thing it runs on when the page gave one. */
function CommandHint({
  command,
  scope,
  onClearScope,
}: {
  command: AgentCommandInfo | undefined;
  scope: CommandScope | undefined;
  onClearScope: (() => void) | undefined;
}) {
  const target = command?.target ? scope?.target : "";
  if (!command) return null;
  return (
    <p class={HINT}>
      <span>
        <strong class="tw:text-ink tw:font-medium">{command.title}</strong> · {command.about}
      </span>
      <code>{commandUsage(command, scope?.service ?? "")}</code>
      {target ? (
        <span class={SCOPE}>
          on <code>{target}</code>
          {onClearScope ? (
            <button type="button" class={SCOPE_CLEAR} aria-label={`Don't run it on ${target}`} onClick={onClearScope}>
              <X size={11} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ) : null}
    </p>
  );
}

/** Under the box: the files the question names, which go with it. */
function MentionHint({ text, files }: { text: string; files: PageFile[] }) {
  const named = mentionsIn(text, files);
  if (!named.length) return null;
  return (
    <p class={HINT}>
      <span>Goes with</span>
      {named.map((each) => (
        <code key={mentionWords(each)}>{mentionWords(each)}</code>
      ))}
    </p>
  );
}

const NO_FILES: PageFile[] = [];

export function Composer({
  busy,
  disabled = false,
  large = false,
  placeholder,
  onSend,
  onStop,
  seed,
  commands = [],
  scope,
  onClearScope,
  followUps = [],
  active = 0,
  onActive,
  model,
  files = NO_FILES,
  compact = false,
  lead,
  tools,
  focusTimes = 0,
}: {
  busy: boolean;
  disabled?: boolean;
  large?: boolean;
  placeholder: string;
  onSend: (question: string) => void;
  onStop: () => void;
  /** Words to put in the box (a suggestion clicked), with a counter so the same words twice still land. */
  seed?: { text: string; times: number } | undefined;
  /** The agent's commands, for the / list. */
  commands?: AgentCommandInfo[];
  /** The service and thing a command runs on when it names none (the page it came from). */
  scope?: CommandScope | undefined;
  onClearScope?: () => void;
  /** The questions the latest answer offers to ask next; the one at `active` shows in the empty box. */
  followUps?: string[];
  active?: number;
  onActive?: (index: number) => void;
  /** The model's button, beside Send. */
  model?: ComponentChildren;
  /** The files an @ can name; none leaves @ an ordinary character. */
  files?: PageFile[];
  /** One low line, for a box in a narrow place (the code editor's chat); no hint about the grey question's keys. */
  compact?: boolean;
  /** What stands before the words typed: the lines asked about. */
  lead?: ComponentChildren;
  /** What stands under the words, beside Send; the box is then a column: its lead, the words, the tools. */
  tools?: ComponentChildren;
  /** Counts the times the box should take the typing. */
  focusTimes?: number;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(0);
  const [menuShut, setMenuShut] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const matches = menuShut ? [] : slashMatches(text, commands, scope?.service ?? "");
  const isMenuOpen = matches.length > 0;
  const mentions = useMentions(area, text, setText, files);
  const isNaming = !isMenuOpen && mentions.files.length > 0;
  const typed = namedCommand(text, commands);
  const ghost = busy || disabled || text ? "" : pickedFollowUp(followUps, active);

  const fit = () => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    if (box.scrollHeight) box.style.height = `${box.scrollHeight + LINE_HEIGHT_ROOM}px`;
  };

  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    area.current?.focus();
  }, [seed?.times]);
  useEffect(fit, [text]);
  useEffect(() => {
    if (focusTimes) area.current?.focus();
  }, [focusTimes]);
  useEffect(() => {
    if (large) area.current?.focus();
  }, [large]);

  const send = () => {
    const question = text.trim();
    if (busy || disabled || !question) return;
    onSend(question);
    setText("");
  };

  const pick = (command: AgentCommandInfo) => {
    setText(completed(command));
    setPicked(0);
    area.current?.focus();
  };

  const takeFollowUp = (event: KeyboardEvent): boolean => {
    const action = followUpKey(event.key, {
      isEmpty: !text,
      count: ghost ? followUps.length : 0,
      active,
      hasModifier: event.shiftKey || event.altKey || event.ctrlKey || event.metaKey,
    });
    if (!action) return false;
    if (action.kind === "take") setText(ghost);
    else onActive?.(action.to);
    return true;
  };

  const isExactName = (command: AgentCommandInfo | undefined) => command && text.trim() === `/${command.name}`;

  const moveInMenu = (event: KeyboardEvent): boolean => {
    if (!isMenuOpen) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      setPicked((now) => (now + step + matches.length) % matches.length);
      return true;
    }
    if (event.key === "Escape") {
      setMenuShut(true);
      return true;
    }
    const chosen = matches[Math.min(picked, matches.length - 1)];
    const isPicking = event.key === "Tab" || (isSendKey(event) && !isExactName(chosen));
    if (isPicking && chosen) {
      pick(chosen);
      return true;
    }
    return false;
  };

  const menuId = isMenuOpen ? MENU_ID : isNaming ? MENTION_MENU_ID : undefined;
  const optionId = isMenuOpen
    ? `${MENU_ID}-${matches[picked]?.name ?? ""}`
    : isNaming
      ? `${MENTION_MENU_ID}-${mentions.picked}`
      : undefined;
  const box = (
    <form
      class={`${BOX}${large ? " aa-large" : ""}${compact ? " aa-compact" : ""}${tools ? " aa-stacked" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) onStop();
        else send();
      }}
    >
      {lead ? <span class="tw:flex-none tw:self-center tw:[.aa-stacked_&]:basis-full">{lead}</span> : null}
      <div class={FIELD}>
        {ghost ? (
          <span class={GHOST} aria-hidden="true">
            {ghost}
            <kbd class={KEY}>Tab</kbd>
          </span>
        ) : null}
        <textarea
          ref={area}
          class={AREA}
          aria-label={
            files.length ? "Your question, / for a command or @ for a file" : "Your question, or / for a command"
          }
          aria-controls={menuId}
          aria-autocomplete="list"
          aria-activedescendant={optionId}
          placeholder={ghost ? "" : placeholder}
          rows={1}
          value={text}
          disabled={disabled}
          onInput={(event) => {
            setText(event.currentTarget.value);
            setPicked(0);
            setMenuShut(false);
            mentions.onCaret();
          }}
          onClick={mentions.onCaret}
          onBlur={() => {
            setMenuShut(true);
            mentions.close();
          }}
          onFocus={() => setMenuShut(false)}
          onKeyDown={(event) => {
            if (moveInMenu(event) || (isNaming && mentions.onKey(event)) || takeFollowUp(event)) {
              event.preventDefault();
              return;
            }
            if (!isSendKey(event)) return;
            event.preventDefault();
            send();
          }}
        />
      </div>
      {tools ? <span class="tw:flex tw:flex-1 tw:items-center tw:min-w-0 tw:h-9 tw:pl-1">{tools}</span> : null}
      {model}
      {busy ? (
        <button class={`${SEND} aa-stop`} type="submit" aria-label="Stop: answer with what it read so far">
          <Square size={14} fill="currentColor" strokeWidth={0} aria-hidden="true" />
        </button>
      ) : (
        <button class={SEND} type="submit" aria-label="Ask" disabled={disabled || !text.trim()}>
          <ArrowUp size={large ? 20 : 17} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
      {isMenuOpen ? (
        <CommandMenu matches={matches} picked={picked} service={scope?.service ?? ""} onPick={pick} />
      ) : null}
      {isNaming ? <MentionMenu mentions={mentions} /> : null}
    </form>
  );
  return (
    <div class="aa-ag-ask tw:w-full">
      {box}
      <CommandHint command={typed} scope={scope} onClearScope={onClearScope} />
      <MentionHint text={text} files={files} />
      {ghost && !compact && !tools ? (
        <p class={HINT}>Tab takes the grey question · ↑ ↓ another · or type your own</p>
      ) : null}
    </div>
  );
}
