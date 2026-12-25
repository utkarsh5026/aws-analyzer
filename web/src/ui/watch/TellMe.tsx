/**
 * "Tell me when...": told once when something is over, on whatever page you're on and by the browser when it's hidden.
 * A button with a menu beside a page's Watch button, a button for one execution, and on the wall each thing's choices
 * and what it's being waited for. What can be waited for comes with each kind from the server.
 */

import { BellRing, Check, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Tile, TileWait } from "../../api/watch";
import { pendingWait, type Watchable, waitWords } from "../../lib/watch";
import { forgetWait, tellWhen, wall, watchedAs } from "../../watch";
import { Popup } from "../chat/Popup";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const MENU = "aa-tell-menu tw:top-full tw:right-0 tw:mt-1.5 tw:w-max tw:max-w-[22rem] tw:p-1.5 tw:text-left";
const MENU_TITLE = "tw:m-0 tw:px-2.5 tw:pt-1 tw:pb-1.5 tw:text-muted tw:[&]:[font:400_.78rem_var(--sans)]";
const CHOICE = [
  "aa-tell-choice tw:flex tw:items-center tw:justify-between tw:gap-3 tw:w-full tw:py-1.5 tw:px-2.5 tw:border-0",
  "tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer tw:[&]:[font:400_.86rem_var(--sans)]",
  "tw:hover:bg-accent-soft tw:focus-visible:bg-accent-soft",
].join(" ");
const ON = "tw:text-ok! tw:[border-color:color-mix(in_srgb,var(--ok)_45%,var(--line))]!";
const WAIT = [
  "aa-wait tw:flex tw:items-baseline tw:gap-1.5 tw:m-0 tw:text-[.8rem] tw:leading-[1.45] tw:text-muted",
  "tw:[&_svg]:flex-none tw:[&_svg]:self-center tw:[&.aa-done]:text-ok tw:[&.aa-done.aa-bad]:text-bad",
  "tw:[&_strong]:font-semibold",
].join(" ");
const WAIT_DROP = [
  "tw:border-0 tw:p-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:self-center",
  "tw:inline-flex tw:rounded-sm tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const BELL = 14;

function choicesOf(kindKey: string) {
  return wall.value?.kinds.find((kind) => kind.kind === kindKey)?.waits ?? [];
}

/** Asks for a wait, or takes it away when it's on. */
function toggleWait(thing: Watchable, tile: Tile | undefined, key: string, about = "") {
  const on = pendingWait(tile, key, about);
  return tile && on ? forgetWait(tile.id, on.id) : tellWhen(thing, key, about);
}

/** The button beside a page's Watch button; nothing for a thing that has nothing to wait for. */
export function TellMeButton({ thing }: { thing: Watchable }) {
  const choices = choicesOf(thing.kind);
  const tile = watchedAs(thing);
  if (!choices.length) return null;
  const isOn = tile?.waits.some((wait) => !wait.done_at);
  return (
    <Popup
      hint="Be told once, on any page, when something here is over"
      buttonClass={`${GHOST} aa-tell tw:ml-0! tw:inline-flex tw:items-center tw:gap-1.5${isOn ? ` ${ON}` : ""}`}
      boxClass={MENU}
      title="Tell me when"
      face={
        <>
          <Icon of={BellRing} size={BELL} />
          Tell me when…
        </>
      }
    >
      {(close) => (
        <>
          <p class={MENU_TITLE}>Tell me once, when</p>
          {choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              class={CHOICE}
              aria-pressed={Boolean(pendingWait(tile, choice.key))}
              onClick={() => {
                close();
                void toggleWait(thing, tile, choice.key);
              }}
            >
              {choice.label}
              {pendingWait(tile, choice.key) ? <Icon of={Check} size={BELL} /> : null}
            </button>
          ))}
        </>
      )}
    </Popup>
  );
}

/** The button on a running execution: tells when that one ends, and how. */
export function TellWhenFinished({ machine, execution }: { machine: string; execution: string }) {
  const [isSending, setSending] = useState(false);
  const thing = { kind: "state machine", name: machine };
  const tile = watchedAs(thing);
  const isOn = Boolean(pendingWait(tile, "execution", execution));
  const toggle = async () => {
    setSending(true);
    await toggleWait(thing, tile, "execution", execution);
    setSending(false);
  };
  return (
    <button
      type="button"
      class={`${GHOST} aa-tell${isOn ? ` ${ON}` : ""}`}
      aria-pressed={isOn}
      disabled={isSending}
      title={isOn ? "Click to not be told" : "Be told once, on any page, when it ends and how"}
      onClick={toggle}
    >
      <Icon of={BellRing} size={BELL} />
      {isOn ? "Will tell you when it finishes" : "Tell me when it finishes"}
    </button>
  );
}

function WaitLine({ tile, wait }: { tile: Tile; wait: TileWait }) {
  const { lead, more } = waitWords(wait);
  const done = wait.done_at ? ` aa-done${wait.is_bad ? " aa-bad" : ""}` : "";
  return (
    <p class={`${WAIT}${done}`}>
      <Icon of={wait.done_at && !wait.is_bad ? Check : BellRing} size={13} />
      <span>
        <strong>{lead}</strong>
        {more ? ` · ${more}` : ""}
      </span>
      <button
        type="button"
        class={WAIT_DROP}
        aria-label={wait.done_at ? `Dismiss: ${lead}` : `Don't tell me when ${wait.label}`}
        onClick={() => forgetWait(tile.id, wait.id)}
      >
        <Icon of={X} alone size={12} />
      </button>
    </p>
  );
}

/** On the wall: what a thing is waited for, how far it is, and how each one ended until it's dismissed. */
export function Waits({ tile }: { tile: Tile }) {
  return (
    <>
      {tile.waits.map((wait) => (
        <WaitLine key={wait.id} tile={tile} wait={wait} />
      ))}
    </>
  );
}

/** On the wall: the choices of a thing, in its lane, without the ones already waited for. */
export function TellChoices({ tile, onPicked }: { tile: Tile; onPicked: () => void }) {
  const left = choicesOf(tile.kind).filter((choice) => !pendingWait(tile, choice.key));
  return (
    <p class="aa-tell-choices tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:m-0 tw:mt-1 tw:text-[.8rem] tw:text-muted">
      {left.length ? "Tell me when" : "You'll be told about everything there is to tell"}
      {left.map((choice) => (
        <button
          key={choice.key}
          type="button"
          class={GHOST}
          onClick={() => {
            onPicked();
            void tellWhen({ kind: tile.kind, name: tile.name }, choice.key);
          }}
        >
          {choice.label}
        </button>
      ))}
    </p>
  );
}

/** Whether a thing of this kind has anything to wait for. */
export function canTell(tile: Tile): boolean {
  return choicesOf(tile.kind).length > 0;
}
