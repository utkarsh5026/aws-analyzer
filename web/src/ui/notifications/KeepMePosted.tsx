/**
 * What follows a running thing to its end from its page: opened while it runs, it's followed by itself, so whoever
 * moves on is told when it's done; the button says so, and turns it off. In a list, or with that setting off, the button
 * is what starts it. Once it ends with the page still open, the page reads itself again.
 */

import { BellRing } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { askToNotify } from "../../desktopNotice";
import { follow, letGoOf } from "../../follows";
import { type Followable, followId } from "../../lib/follows";
import { notificationList, useFollowedHere } from "../../notifications";
import { letGo, tellsWhatIOpen } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const BELL = 14;
const ON = "tw:text-ok! tw:[border-color:color-mix(in_srgb,var(--ok)_45%,var(--line))]!";

interface KeepMePostedProps {
  /** The thing, while it runs; the button isn't drawn for one that has ended. */
  thing: Followable;
  /** Whether the reader opened this very thing, rather than a list it's in. */
  isOpened?: boolean;
  /** Has the page read itself again, once it has ended. */
  onEnded: () => void;
}

/** Calls `onEnded` once, when a thing that was followed isn't under way any more and its end was told. */
function useEnd(id: string, isGoing: boolean, onEnded: () => void) {
  const wasGoing = useRef("");
  const isTold = notificationList.value?.notifications.some((each) => each.id === id) ?? false;
  useEffect(() => {
    if (isGoing) wasGoing.current = id;
    else if (isTold && wasGoing.current === id) {
      wasGoing.current = "";
      onEnded();
    }
  }, [id, isGoing, isTold]);
  return () => {
    wasGoing.current = id;
  };
}

export function KeepMePosted({ thing, isOpened = false, onEnded }: KeepMePostedProps) {
  const id = followId(thing);
  const [isSending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const isGoing = notificationList.value?.under_way.some((each) => each.id === id) ?? false;
  const expectEnd = useEnd(id, isGoing, onEnded);
  useFollowedHere(id);

  const send = async (change: () => Promise<void>, isAsked: boolean) => {
    setSending(true);
    setProblem("");
    try {
      await change();
    } catch (failure) {
      if (isAsked) setProblem(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSending(false);
    }
  };
  const start = (isAsked: boolean) =>
    send(async () => {
      await follow(thing);
      expectEnd();
    }, isAsked);

  useEffect(() => {
    if (isOpened && tellsWhatIOpen.peek() && !letGo.peek().includes(id)) void start(false);
  }, [id]);

  const toggle = () => {
    if (isGoing) return send(() => letGoOf(id), true);
    askToNotify();
    return start(true);
  };
  return (
    <span class="aa-posted tw:inline-flex tw:items-center tw:gap-2">
      <button
        type="button"
        class={`${GHOST} aa-tell${isGoing ? ` ${ON}` : ""}`}
        aria-pressed={isGoing}
        disabled={isSending}
        title={isGoing ? "Carry on: I'll say so on any page. Click to not be told" : "Be told on any page when it ends"}
        onClick={toggle}
      >
        <Icon of={BellRing} size={BELL} />
        {isGoing ? "Will tell you when it's done" : "Tell me when it's done"}
      </button>
      {problem ? (
        <span role="status" class="tw:text-bad tw:text-[.8rem]">
          {problem}
        </span>
      ) : null}
    </span>
  );
}
