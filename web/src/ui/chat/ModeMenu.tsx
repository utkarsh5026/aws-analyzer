/** What a question brings back, picked in the question box: an answer, or only the passages found. */

import { Check, ChevronDown, MessageSquare, Search } from "lucide-preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { stepTo } from "../../lib/choices";
import { Icon } from "../Icon";
import { BOX_BUTTON, Popup } from "./Popup";

const LINE = [
  "aa-chat-mode tw:flex tw:items-center tw:gap-3 tw:w-full tw:py-2 tw:px-2.5 tw:border-0 tw:rounded-[9px]",
  "tw:[background:none] tw:font-sans tw:text-left tw:text-ink tw:cursor-pointer tw:hover:bg-paper-2",
  "tw:focus-visible:bg-paper-2",
].join(" ");

const MODES = [
  {
    retrieveOnly: false,
    title: "Answer",
    about: "The model writes an answer from the passages it finds, and cites them",
  },
  {
    retrieveOnly: true,
    title: "Search only",
    about: "Every passage the question finds, best first, with no model and no answer",
  },
];

interface ModesProps {
  retrieveOnly: boolean;
  onPick: (retrieveOnly: boolean) => void;
}

function Modes({ retrieveOnly, onPick }: ModesProps) {
  const list = useRef<HTMLDivElement>(null);
  const lines = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
  useLayoutEffect(() => lines()[MODES.findIndex((mode) => mode.retrieveOnly === retrieveOnly)]?.focus(), []);
  const keyed = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const all = lines();
    const now = all.indexOf(document.activeElement as HTMLButtonElement);
    all[stepTo(now, event.key === "ArrowDown" ? 1 : -1, all.length)]?.focus();
  };
  return (
    <div ref={list} role="menu" tabIndex={-1} aria-label="What comes back" onKeyDown={keyed}>
      {MODES.map((mode) => (
        <button
          key={mode.title}
          type="button"
          class={LINE}
          role="menuitemradio"
          aria-checked={mode.retrieveOnly === retrieveOnly}
          onClick={() => onPick(mode.retrieveOnly)}
        >
          <span class="tw:flex-1 tw:min-w-0">
            <span class="tw:block tw:text-[.88rem] tw:font-medium">{mode.title}</span>
            <span class="tw:block tw:text-muted tw:text-[.78rem] tw:leading-[1.4]">{mode.about}</span>
          </span>
          <span class="tw:grid tw:w-4 tw:text-accent">
            {mode.retrieveOnly === retrieveOnly ? <Icon of={Check} alone size={14} /> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ModeMenu({ retrieveOnly, onPick, opensUp }: ModesProps & { opensUp: boolean }) {
  const words = retrieveOnly ? "Search only" : "Answer";
  return (
    <Popup
      label={`What comes back: ${words}`}
      hint="An answer, or only the passages found"
      title="What comes back"
      isMenu
      buttonClass={`aa-chat-modes ${BOX_BUTTON}`}
      boxClass={`tw:left-0 tw:w-[320px] tw:p-1.5 ${opensUp ? "tw:bottom-[calc(100%_+_18px)]" : "tw:top-[calc(100%_+_18px)]"}`}
      face={
        <>
          <Icon of={retrieveOnly ? Search : MessageSquare} alone size={15} />
          {words}
          <ChevronDown class="tw:text-muted" size={13} aria-hidden="true" />
        </>
      }
    >
      {(close) => (
        <Modes
          retrieveOnly={retrieveOnly}
          onPick={(picked) => {
            onPick(picked);
            close();
          }}
        />
      )}
    </Popup>
  );
}
