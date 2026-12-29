/**
 * The button that watches a thing, on its page and on its line in a list: "Watch", then "Watching" with a green dot.
 * W does the same from the keyboard, for the line the pointer or the focus is on, else for the page's own thing.
 */

import { Eye } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { parseRoute, type Route } from "../../lib/route";
import { thingOf, type Watchable } from "../../lib/watch";
import { unwatch, wall, watchedAs, watchThing } from "../../watch";
import { Icon } from "../Icon";
import { TellMeButton } from "./TellMe";

const BUTTON = [
  "aa-watch tw:inline-flex tw:items-center tw:flex-none tw:border tw:border-line-2 tw:rounded-md tw:bg-surface",
  "tw:text-muted tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent tw:[&]:[font-family:var(--sans)]",
  "tw:[&]:font-normal tw:whitespace-nowrap tw:disabled:opacity-60",
  "tw:motion-safe:[transition:border-color_.12s_ease,color_.12s_ease,opacity_.12s_ease]",
  "tw:[&.aa-on]:text-ok tw:[&.aa-on]:[border-color:color-mix(in_srgb,var(--ok)_45%,var(--line))]",
].join(" ");
const ON_PAGE = "tw:py-[3px] tw:px-2.5 tw:[&]:text-[.8rem]";
/** The two buttons at the end of a page's title, with the title's other button right after them. */
const PAIR =
  "tw:inline-flex tw:items-center tw:gap-2 tw:flex-none tw:ml-auto tw:-mr-1 tw:[&_>_*]:flex tw:[.aa-pagetitle_&_+_.aa-ghost]:ml-0";
/** On a list's line it shows once the line is pointed at or focused, or while it's watched. */
const ON_LINE = [
  "tw:relative tw:[pointer-events:auto] tw:py-0 tw:px-1.5 tw:text-[.72rem]! tw:leading-[1.7] tw:self-center",
  "tw:opacity-0 tw:[&.aa-on]:opacity-100 tw:focus-visible:opacity-100",
  "tw:[:is(li,tr):is(:hover,:focus-within)_&]:opacity-100",
].join(" ");

function useWatching(thing: Watchable) {
  const [isSending, setSending] = useState(false);
  const tile = watchedAs(thing);
  const toggle = async () => {
    setSending(true);
    await (tile ? unwatch(tile.id) : watchThing(thing));
    setSending(false);
  };
  return { isOn: Boolean(tile), isSending, toggle };
}

function WatchButton({ thing, onLine }: { thing: Watchable; onLine: boolean }) {
  const { isOn, isSending, toggle } = useWatching(thing);
  const place = onLine ? { "data-watch": "" } : { "data-watch-page": "" };
  const hint = isOn ? "On your Watch tab. Click to stop watching (W)" : "Keep an eye on it from the Watch tab (W)";
  return (
    <button
      type="button"
      class={`${BUTTON} ${onLine ? ON_LINE : ON_PAGE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      aria-label={`Watch ${thing.name}`}
      title={hint}
      disabled={isSending}
      onClick={toggle}
      {...place}
    >
      <Icon of={Eye} size={onLine ? 12 : 14} />
      {isOn ? "Watching" : "Watch"}
    </button>
  );
}

/** The Watch button of the thing a page's address names, and what to tell about it; nothing when it's not one that can be watched. */
export function WatchPageButton({ route }: { route: Route }) {
  const thing = thingOf(route, wall.value?.kinds ?? []);
  if (!thing) return null;
  return (
    <span class={PAIR}>
      <WatchButton key={`${thing.kind} ${thing.name}`} thing={thing} onLine={false} />
      <TellMeButton thing={thing} />
    </span>
  );
}

/** The Watch button of the thing a list's line links to; nothing when it's not one that can be watched. */
export function WatchLineButton({ href }: { href: string }) {
  const thing = thingOf(parseRoute(href), wall.value?.kinds ?? []);
  return thing ? <WatchButton key={`${thing.kind} ${thing.name}`} thing={thing} onLine /> : null;
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable || Boolean(target.closest("input, textarea, select, dialog, .cm-editor, .monaco-editor"))
  );
}

/** W watches, or stops watching, the line pointed at, else the page's own thing. */
export function useWatchKey() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isHeld = event.ctrlKey || event.metaKey || event.altKey || event.repeat;
      if (event.key.toLowerCase() !== "w" || isHeld || isTyping(event.target)) return;
      const pointedAt = document.querySelector<HTMLButtonElement>(":is(li, tr):is(:hover, :focus-within) [data-watch]");
      (pointedAt ?? document.querySelector<HTMLButtonElement>("[data-watch-page]"))?.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
