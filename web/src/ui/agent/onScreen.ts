/**
 * What passes between a page and the agent's panel beside it: what the page says about itself (useSays, the newest part
 * that says something winning, since an execution's verdict is mounted after its list's), the rows pointed at for the
 * next question, whether the user is pointing now, and the rows a citation lights.
 */

import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { ShownThing } from "../../lib/askFocus";
import type { Askable, Says } from "../../lib/onScreen";

interface Speaker {
  id: symbol;
  says: Says;
  thing: ShownThing | null;
}

const speakers = signal<Speaker[]>([]);

/** The things pointed at, which the next questions go with. */
export const pointedAt = signal<Askable[]>([]);

/** Whether the next click on the page picks what it's on, for the agent. */
export const isPointing = signal(false);

/** The values of the rows a citation is about, lit on the page. */
export const litThings = signal<string[]>([]);

/** Counts the times the question box should take the typing. */
export const boxFocus = signal(0);

/** What the page says about itself, null while it says nothing. */
export function pageSays(): Says | null {
  return speakers.value.at(-1)?.says ?? null;
}

/** The thing a part of the page is showing that its address doesn't name (the execution picked for the user), or null. */
export function shownThing(): ShownThing | null {
  return speakers.value.at(-1)?.thing ?? null;
}

/** Tells the panel what this part of the page says and shows, for as long as it's there; null says nothing. */
export function useSays(says: Says | null, thing: ShownThing | null = null) {
  const key = JSON.stringify([says, thing]);
  useEffect(() => {
    if (!says) return;
    const id = Symbol("says");
    speakers.value = [...speakers.peek(), { id, says, thing }];
    return () => {
      speakers.value = speakers.peek().filter((speaker) => speaker.id !== id);
    };
  }, [key]);
}

/** Whether two things are the same one; a run and its retry share a request ID, so how each reads counts too. */
function isSame({ part }: Askable, other: Askable): boolean {
  return part.key === other.part.key && part.value === other.part.value && part.text === other.part.text;
}

/** Adds what was pointed at to the next question, once, and gives the box the typing. */
export function askAbout(thing: Askable) {
  const isThere = pointedAt.value.some((each) => isSame(each, thing));
  if (!isThere) pointedAt.value = [...pointedAt.value, thing];
  isPointing.value = false;
  boxFocus.value += 1;
}
