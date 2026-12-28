/**
 * The bell in the bar, on every page: how many notifications weren't looked at, a dot while something you started is
 * under way, and what's behind it. Nim sums it up; then what's under way, what needs you, and the rest by day, a
 * failure as one line that says how it ended. A line opens the page that shows it, which marks it as looked at.
 */

import { Bell as BellIcon } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { Notification } from "../../api/notifications";
import { newsOf } from "../../lib/briefing";
import { bellWords, byDay, countWords, unread } from "../../lib/notifications";
import { WATCH_PAGE } from "../../lib/watch";
import { clearNotifications, isBellOpen, markRead, notificationList, notificationsError } from "../../notifications";
import { tellsWhatIOpen, tellWhatIOpen } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { SmallTrouble } from "../nim/Said";
import { useDetailsMenu } from "../useDetailsMenu";
import { NewsLine, UnderWayLine } from "./NewsLine";
import { NimBriefing } from "./NimBriefing";

const MENU = [
  "aa-bell tw:relative tw:flex-none tw:[&_summary]:relative tw:[&_summary]:grid tw:[&_summary]:place-items-center",
  "tw:[&_summary]:w-8 tw:[&_summary]:h-8 tw:[&_summary]:border tw:[&_summary]:border-line-2",
  "tw:[&_summary]:rounded-lg tw:[&_summary]:bg-surface tw:[&_summary]:text-ink tw:[&_summary]:cursor-pointer",
  "tw:[&_summary]:list-none tw:[&_summary:hover]:border-accent tw:[&[open]_summary]:border-accent",
  "tw:[&[open]_summary]:bg-accent-soft tw:[&_summary::-webkit-details-marker]:hidden",
].join(" ");
/** Swings once each time there's more to look at: its key is the count. */
const RINGING = "aa-bell-ringing tw:grid tw:origin-top tw:motion-safe:[animation:aa-ring-bell_.7s_ease]";
const COUNT = [
  "aa-bell-count tw:absolute tw:-top-1.5 tw:-right-1.5 tw:grid tw:place-items-center tw:min-w-4.5 tw:h-4.5 tw:px-1",
  "tw:rounded-full tw:bg-accent tw:text-surface tw:text-[.68rem] tw:font-semibold tw:leading-none tw:[&.aa-bad]:bg-bad",
  "tw:motion-safe:[animation:aa-pop_.25s_ease]",
].join(" ");
const GOING = [
  "aa-bell-going tw:absolute tw:-bottom-1 tw:-right-1 tw:w-2.5 tw:h-2.5 tw:rounded-full tw:border-2 tw:border-surface",
  "tw:bg-accent tw:after:absolute tw:after:-inset-1 tw:after:content-[''] tw:after:rounded-full tw:after:bg-accent",
  "tw:after:opacity-0 tw:after:motion-safe:[animation:aa-ping_1.8s_ease-out_infinite]",
].join(" ");
const PANEL = [
  "aa-bell-panel tw:absolute tw:right-0 tw:top-[calc(100%_+_8px)] tw:z-30 tw:flex tw:flex-col",
  "tw:w-[min(500px,92vw)] tw:max-h-[min(80vh,760px)] tw:border tw:border-line tw:rounded-lg tw:bg-surface",
  "tw:[box-shadow:0_18px_48px_rgba(20,32,28,.18)] tw:[:root[data-theme='dark']_&]:[box-shadow:0_18px_48px_rgba(0,0,0,.5)]",
  "tw:motion-safe:[animation:aa-spring_.2s_cubic-bezier(.2,1.1,.3,1)] tw:[transform-origin:100%_0]",
].join(" ");
const GROUP = [
  "aa-bell-group tw:m-0 tw:pt-3.5 tw:pb-1 tw:px-5 tw:text-muted tw:text-[.76rem] tw:font-semibold",
  "tw:[&.aa-bad]:text-bad",
].join(" ");
const FOOT = [
  "aa-bell-foot tw:flex tw:flex-none tw:items-center tw:gap-2 tw:py-2.5 tw:px-5 tw:border-t tw:border-t-line",
  "tw:text-[.82rem] tw:[&_a]:mr-auto tw:[&_a]:text-muted tw:[&_a]:no-underline tw:[&_a:hover]:text-accent",
].join(" ");

const ALWAYS = [
  "aa-bell-always tw:group tw:flex tw:flex-none tw:items-center tw:gap-4 tw:w-full tw:py-2.5 tw:px-5 tw:border-0",
  "tw:border-t tw:border-solid tw:border-t-line tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:[&]:[font:400_.84rem_var(--sans)] tw:hover:bg-[color-mix(in_srgb,var(--paper-2)_60%,transparent)]",
].join(" ");
const TRACK = [
  "tw:relative tw:flex-none tw:w-8.5 tw:h-5 tw:rounded-full tw:bg-line-2 tw:group-aria-checked:bg-accent",
  "tw:after:absolute tw:after:top-0.5 tw:after:left-0.5 tw:after:w-4 tw:after:h-4 tw:after:rounded-full",
  "tw:after:bg-surface tw:after:content-[''] tw:group-aria-checked:after:translate-x-3.5",
  "tw:motion-safe:after:[transition:translate_.15s_ease]",
].join(" ");

function Group({ title, isBad = false, children }: { title: string; isBad?: boolean; children: ComponentChildren }) {
  return (
    <section aria-label={title}>
      <h3 class={`${GROUP}${isBad ? " aa-bad" : ""}`}>{title}</h3>
      <ul class="tw:m-0 tw:p-0 tw:list-none">{children}</ul>
    </section>
  );
}

function News({ onOpen }: { onOpen: (id: string) => void }) {
  const all = notificationList.value?.notifications ?? [];
  const going = notificationList.value?.under_way ?? [];
  const now = new Date();
  const { needs } = newsOf(all);
  const others = all.filter((each) => !needs.includes(each));
  const line = (each: Notification, step: number) => (
    <NewsLine key={each.id} notification={each} now={now} step={step} onOpen={() => onOpen(each.id)} />
  );
  return (
    <div class="aa-bell-news tw:min-h-0 tw:overflow-y-auto tw:pb-2">
      {going.length ? (
        <Group title="Under way">
          {going.map((each) => (
            <UnderWayLine key={each.id} going={each} onOpen={() => onOpen(each.id)} />
          ))}
        </Group>
      ) : null}
      {needs.length ? (
        <Group title="Needs you" isBad>
          {needs.map(line)}
        </Group>
      ) : null}
      {byDay(others, now).map(({ day, items }) => (
        <Group key={day} title={day}>
          {items.map(line)}
        </Group>
      ))}
    </div>
  );
}

/** Whether what's opened while it runs is followed by itself (KeepMePosted.tsx). */
function AlwaysSwitch() {
  const isOn = tellsWhatIOpen.value;
  return (
    <button type="button" class={ALWAYS} role="switch" aria-checked={isOn} onClick={() => tellWhatIOpen(!isOn)}>
      <span class="tw:flex-1">
        <span class="tw:block tw:font-medium">Always tell me about what I open</span>
        <span class="tw:block tw:text-muted tw:text-[.78rem]">
          {isOn
            ? "Open something still running and move on: I'll say when it's done"
            : "Off: click Tell me when it's done on its page"}
        </span>
      </span>
      <span class={TRACK} aria-hidden="true" />
    </button>
  );
}

function Foot({ onLeave }: { onLeave: () => void }) {
  const all = notificationList.value?.notifications ?? [];
  return (
    <footer class={FOOT}>
      <a href={`#/${WATCH_PAGE}`} onClick={onLeave}>
        Choose what I watch
      </a>
      <button type="button" class={GHOST} disabled={!unread(all).length} onClick={() => markRead()}>
        Mark all read
      </button>
      <button
        type="button"
        class={GHOST}
        disabled={!all.some((each) => each.state !== "going_on")}
        title="Forgets these, but keeps what hasn't recovered yet"
        onClick={clearNotifications}
      >
        Clear
      </button>
    </footer>
  );
}

/** The bell and what it opens, drawn only while it's open so that Nim says it afresh. */
export function Bell() {
  const menu = useDetailsMenu();
  const isOpen = isBellOpen.value;
  const waiting = unread(notificationList.value?.notifications ?? []);
  const isGoing = Boolean(notificationList.value?.under_way.length);
  const close = () => {
    if (menu.current) menu.current.open = false;
  };
  const open = (id: string) => {
    markRead([id]);
    close();
  };
  const isBad = waiting.some((each) => each.tone === "bad");
  const words = bellWords(waiting.length);
  return (
    <details
      class={MENU}
      ref={menu}
      onToggle={(event) => {
        isBellOpen.value = event.currentTarget.open;
      }}
    >
      <summary title={words} aria-label={words}>
        <span key={waiting.length} class={waiting.length ? RINGING : ""}>
          <Icon of={BellIcon} alone size={16} />
        </span>
        {waiting.length ? (
          <span class={`${COUNT}${isBad ? " aa-bad" : ""}`} aria-hidden="true">
            {countWords(waiting.length)}
          </span>
        ) : null}
        {isGoing ? <span class={GOING} title="Something I'll tell you the end of is under way" /> : null}
      </summary>
      {isOpen ? (
        <section class={PANEL} aria-label="Notifications">
          <NimBriefing onOpen={open} />
          {notificationsError.value ? (
            <SmallTrouble class="tw:m-0 tw:py-2 tw:px-5 tw:text-bad tw:text-[.82rem]">
              {`Couldn't reach the list: ${notificationsError.value}`}
            </SmallTrouble>
          ) : null}
          <News onOpen={open} />
          <AlwaysSwitch />
          <Foot onLeave={close} />
        </section>
      ) : null}
    </details>
  );
}
