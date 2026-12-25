/**
 * What the page says when it has nothing to show, with Nim beside the words: an error (its mood read from the error's
 * own words; one about a permission says which, with the policy to add), and a place with nothing in it.
 */

import type { ComponentChildren } from "preact";
import { readDenied } from "../../lib/denied";
import { type Mood, moodOfError } from "../../lib/nim";
import { errorAsks } from "../../lib/nimAnswers";
import { AccessNeeded } from "../AccessNeeded";
import { STATUS } from "../look";
import { LiveNim } from "./LiveNim";
import { Bubble, Questions, useTalk } from "./Talk";

const TROUBLE_SIZE = 76;
const NOTHING_SIZE = 88;

function TroubleWords({ words }: { words: string }) {
  const talk = useTalk(errorAsks(words));
  return (
    <div
      class="aa-trouble tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:items-center tw:gap-x-5 tw:gap-y-3 tw:py-5 tw:px-3"
      role="alert"
    >
      <LiveNim mood={moodOfError(words)} size={TROUBLE_SIZE} isTalking={talk.isTalking} />
      <div class="tw:min-w-0">
        <p class={`${STATUS} aa-bad tw:m-0! tw:max-w-[70ch]`}>{words}</p>
        <Questions talk={talk} />
      </div>
      <Bubble talk={talk} />
    </div>
  );
}

/**
 * An error where a page or a tab would be: Nim's weather says what kind it is before the words are read, and it can be
 * asked what to do about the kinds that mean the same on every service.
 */
export function Trouble({ children }: { children: string }) {
  const denied = readDenied(children);
  if (denied) return <AccessNeeded denied={denied} words={children} />;
  return <TroubleWords words={children} />;
}

/** An error in a part of the page, a line of its own `class`: a missing permission says how to get it here too. */
export function SmallTrouble({ class: look, children }: { class: string; children: string }) {
  const denied = readDenied(children);
  if (denied) return <AccessNeeded denied={denied} words={children} isSmall />;
  return (
    <p class={`${look} aa-bad`} role="alert">
      {children}
    </p>
  );
}

/** Nothing here, which is no error: an empty folder, no runs in the time picked. */
export function Nothing({ mood = "empty", children }: { mood?: Mood; children: ComponentChildren }) {
  return (
    <div class="aa-nothing tw:flex tw:flex-col tw:items-center tw:gap-3.5 tw:py-5 tw:px-4 tw:text-center">
      <LiveNim mood={mood} size={NOTHING_SIZE} />
      <div>{children}</div>
    </div>
  );
}
