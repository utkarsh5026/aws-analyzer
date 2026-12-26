/**
 * The top of the bell's list: Nim sums up what happened since you last looked, in the weather that suits it, with the
 * place to start as a button and questions it answers from the list (lib/briefing.ts).
 */

import { ArrowRight } from "lucide-preact";
import { type Briefing, briefing } from "../../lib/briefing";
import { textWords, wordStep } from "../../lib/nimAnswers";
import { notificationList } from "../../notifications";
import { Icon } from "../Icon";
import { LiveNim } from "../nim/LiveNim";
import { Bubble, Questions, useTalk } from "../nim/Talk";
import { BUTTON } from "../overview/Parts";

const NIM_PX = 82;

const TOP = [
  "aa-bell-nim tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-4 tw:items-center tw:pt-5 tw:pb-4 tw:px-5",
  "tw:rounded-t-[14px] tw:[background:linear-gradient(160deg,var(--accent-soft),var(--surface)_75%)]",
  "tw:[&.aa-tone-bad]:[background:linear-gradient(160deg,var(--bad-soft),var(--surface)_75%)]",
  "tw:[&.aa-tone-ok]:[background:linear-gradient(160deg,color-mix(in_srgb,var(--ok)_13%,var(--surface)),var(--surface)_75%)]",
].join(" ");
const HEADLINE = "aa-bell-headline tw:m-0 tw:text-[1.14rem] tw:font-semibold tw:leading-snug";
const DETAIL = "aa-bell-detail tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.86rem] tw:leading-normal";

/** The headline, said word by word. */
function Said({ text }: { text: string }) {
  const words = textWords(text);
  return (
    <h2 class={HEADLINE} style={{ "--aa-word": `${wordStep(words.length)}ms` }}>
      {words.map((word, index) => (
        <span key={`${index}${word}`} class="aa-word" style={{ "--aa-i": index }}>
          {word}
        </span>
      ))}
    </h2>
  );
}

function Start({ said, onOpen }: { said: Briefing; onOpen: (id: string) => void }) {
  const { start } = said;
  if (!start) return null;
  return (
    <a class={`${BUTTON} aa-primary aa-bell-start tw:mt-3`} href={start.href} onClick={() => onOpen(start.id)}>
      {start.action}
      <Icon of={ArrowRight} size={14} />
    </a>
  );
}

export function NimBriefing({ onOpen }: { onOpen: (id: string) => void }) {
  const said = briefing(notificationList.value ?? { notifications: [], under_way: [], revision: "" });
  const talk = useTalk(said.asks);
  const mood = talk.mood ?? said.mood;
  return (
    <header class={`${TOP}${said.tone ? ` aa-tone-${said.tone}` : ""}`}>
      <LiveNim key={mood} mood={mood} size={NIM_PX} isTalking={talk.isTalking} />
      <div class="tw:min-w-0" role="status">
        <Said key={said.headline} text={said.headline} />
        {said.detail ? <p class={DETAIL}>{said.detail}</p> : null}
        <Start said={said} onOpen={onOpen} />
        <Questions talk={talk} />
      </div>
      <Bubble talk={talk} />
    </header>
  );
}
