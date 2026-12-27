/**
 * What messaging's tabs and a queue's, topic's or rule's own page share: the line with when it was read and Read
 * again, the notes on what couldn't be read, the senders a policy keeps out with the command that lets each in, and
 * what a call in a finding does (it opens the place that took its report's).
 */

import { RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import type { LetIn } from "../../api/messaging";
import type { Service } from "../../api/types";
import { Commands } from "../../blocks/Findings";
import type { Action } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import type { DayWindow } from "../../lib/dayWindow";
import { DAY_LIMITS, MESSAGING, messagingPlaceOfCall } from "../../lib/messagingPage";
import { DaysPicker } from "../DaysPicker";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { forgetReads, type Read, useRead } from "../useRead";

interface RegionRead<T> extends Read<T> {
  /** Reads AWS again, and drops what every other tab and page here kept: they all show the same read. */
  onRead: () => void;
}

/** What `address`, one of messaging's, answers, read from AWS afresh on `onRead`. */
export function useRegionRead<T>(address: string): RegionRead<T> {
  const [readings, setReadings] = useState(0);
  const read = useRead<T>(readings ? `${address}&refresh=true&n=${readings}` : address);
  const onRead = () => {
    forgetReads(`api/${MESSAGING}/`);
    setReadings(readings + 1);
  };
  return { ...read, onRead };
}

interface ControlsProps {
  about: string;
  readAt: string;
  reading: boolean;
  onRead: () => void;
  days: DayWindow;
  /** Where the page is with its window written as `args`. */
  hrefFor: (args: Record<string, string>) => string;
}

/** The days read, what's shown (`about`), when it was read, and Read again. */
export function Controls(props: ControlsProps) {
  const { about, readAt, reading, onRead, days, hrefFor } = props;
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      <DaysPicker id="aa-mx-time" days={days} limits={DAY_LIMITS} hrefFor={hrefFor} disabled={reading} />
      <span class="tw:min-w-0 tw:text-muted tw:text-[.86rem] tw:[overflow-wrap:anywhere]">{about}</span>
      <span class="tw:ml-auto" />
      {readAt ? <span class={QUIET}>{`Read ${readAgo(readAt)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        {reading ? (
          "Reading…"
        ) : (
          <>
            <Icon of={RotateCw} />
            Read again
          </>
        )}
      </button>
    </div>
  );
}

/** What couldn't be read, a note each. */
export function Notes({ notes }: { notes: string[] }) {
  return (
    <>
      {notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn`}>
          {note}
        </p>
      ))}
    </>
  );
}

function LetInRow({ letIn }: { letIn: LetIn }) {
  return (
    <li class="tw:flex tw:flex-col tw:gap-1.5 tw:[&+&]:mt-3 tw:[&+&]:pt-3 tw:[&+&]:border-t tw:[&+&]:border-line">
      <p class="tw:m-0 tw:text-[.88rem]">
        <code>{letIn.receiver}</code>
        {` (${letIn.receiver_kind}) keeps `}
        <code>{letIn.senders}</code>
        {" out. This lets them in:"}
      </p>
      <Commands actions={[{ call: letIn.command, cli: true }]} />
      {letIn.note ? <p class="tw:m-0 tw:text-muted tw:text-[.82rem]">{letIn.note}</p> : null}
    </li>
  );
}

/** The senders kept out, each with the command that lets it in; nothing when everyone gets in. */
export function LetThemIn({ letIns }: { letIns: LetIn[] }) {
  if (!letIns.length) return null;
  return (
    <section class={`${OV_PANEL} aa-mx-letin ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Let them in">
      <div class={OV_PANEL_HEAD}>
        <h2>Let them in</h2>
        <span>the red wires above · each command replaces the queue's or function's whole policy</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {letIns.map((letIn) => (
          <LetInRow key={`${letIn.receiver}|${letIn.senders}`} letIn={letIn} />
        ))}
      </ul>
    </section>
  );
}

/** What a call does on messaging's pages: it opens the place that took its report's. */
export function useMessagingActions(service: Service, days: DayWindow) {
  const offered = new Set(service.commands.map((command) => command.name));
  const pageFor = (action: Action) => messagingPlaceOfCall(action, days);
  const run = (action: Action) => {
    const route = pageFor(action);
    if (route) location.hash = route;
  };
  return { offered, run, pageFor };
}
