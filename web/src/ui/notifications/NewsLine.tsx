/**
 * One notification in the bell's list: the service's icon with a mark for how it went, what it's about apart from what
 * happened to it, how a failure stands, the page that shows it, and for a failure the agent to look into it. And what's
 * under way, above them: the same line with its time running.
 */

import { ArrowRight, Check, Eye, type LucideIcon, MessageCircle, TriangleAlert, Undo2, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { Notification, UnderWay } from "../../api/notifications";
import { letGoOf } from "../../follows";
import { readAgo } from "../../lib/ago";
import { agentLook } from "../../lib/briefing";
import { lasted, spanWords, standing, titleParts } from "../../lib/notifications";
import { catalog, openAgent } from "../../state";
import { Icon } from "../Icon";

const TICK_MS = 1000;
const ICON_PX = 34;

const LINE = [
  "aa-bell-line tw:group tw:relative tw:grid tw:grid-cols-[34px_minmax(0,1fr)_auto] tw:gap-x-3.5 tw:py-3 tw:px-5",
  "tw:text-[.84rem] tw:hover:bg-[color-mix(in_srgb,var(--paper-2)_60%,transparent)]",
  "tw:motion-safe:[animation:aa-rise_.3s_ease_backwards] tw:[animation-delay:calc(var(--aa-step,0)*35ms)]",
].join(" ");
const TILE = [
  "aa-bell-tile tw:relative tw:w-[34px] tw:h-[34px] tw:[&_img]:w-full tw:[&_img]:h-full tw:[&_img]:rounded-lg",
].join(" ");
const MARK = [
  "aa-bell-mark tw:absolute tw:-right-1.5 tw:-bottom-1.5 tw:grid tw:place-items-center tw:w-[18px] tw:h-[18px]",
  "tw:rounded-full tw:border-2 tw:border-surface tw:bg-muted tw:text-surface",
  "tw:[&.aa-went-ok]:bg-ok tw:[&.aa-went-bad]:bg-bad",
].join(" ");
const PING = [
  "aa-bell-ping tw:absolute tw:-right-1 tw:-bottom-1 tw:w-3 tw:h-3 tw:rounded-full tw:border-2 tw:border-surface",
  "tw:bg-accent tw:after:absolute tw:after:-inset-1 tw:after:content-[''] tw:after:rounded-full tw:after:bg-accent",
  "tw:after:opacity-0 tw:after:motion-safe:[animation:aa-ping_1.8s_ease-out_infinite]",
].join(" ");
/** The whole line is the link: its `after` covers it, and the other link lies over that. */
const OPEN = [
  "aa-bell-open tw:[&:is(html_*)]:text-ink tw:no-underline tw:[overflow-wrap:anywhere] tw:after:absolute",
  "tw:after:inset-0 tw:after:content-['']",
].join(" ");
const MORE = "aa-bell-more tw:m-0 tw:mt-0.5 tw:text-muted tw:text-[.8rem] tw:line-clamp-2 tw:[overflow-wrap:anywhere]";
const FOOT = "tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:mt-1.5 tw:text-[.78rem]";
const STANDING = [
  "aa-bell-standing tw:text-muted tw:[&.aa-is-going_on]:text-bad tw:[&.aa-is-going_on]:font-semibold",
  "tw:[&.aa-is-recovered]:text-ok",
].join(" ");
const GO = [
  "aa-bell-go tw:inline-flex tw:items-center tw:gap-1 tw:text-accent tw:font-semibold tw:no-underline",
  "tw:group-hover:underline",
].join(" ");
const AGENT = [
  "aa-bell-agent tw:relative tw:z-1 tw:inline-flex tw:items-center tw:gap-1 tw:p-0 tw:border-0 tw:bg-transparent",
  "tw:text-muted tw:text-[.78rem] tw:font-medium tw:cursor-pointer tw:hover:text-accent tw:hover:underline",
].join(" ");
const WHEN = "tw:text-muted tw:text-[.76rem] tw:whitespace-nowrap tw:tabular-nums tw:text-right";
const NEW = "aa-bell-new tw:inline-block tw:w-2 tw:h-2 tw:ml-1.5 tw:rounded-full tw:bg-accent tw:[&.aa-bad]:bg-bad";

const LET_GO = [
  "aa-bell-let-go tw:relative tw:z-1 tw:inline-flex tw:p-1 tw:border-0 tw:rounded-md tw:bg-transparent tw:text-muted",
  "tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2",
].join(" ");

function markOf({ state, tone }: Notification): { icon: LucideIcon; went: string } {
  if (state === "recovered") return { icon: Undo2, went: "ok" };
  if (state === "let_go") return { icon: Eye, went: "off" };
  return tone === "bad" ? { icon: TriangleAlert, went: "bad" } : { icon: Check, went: "ok" };
}

/** A service's icon, or a speech bubble for the agent, which has none of AWS's. */
function ServiceTile({ service }: { service: string }) {
  const known = catalog.value?.services.find((each) => each.key === service);
  if (known) return <img src={`static/icons/${known.icon}.svg`} alt="" width={ICON_PX} height={ICON_PX} />;
  return (
    <span class="tw:grid tw:place-items-center tw:w-full tw:h-full tw:rounded-lg tw:bg-accent-soft tw:text-accent">
      <Icon of={MessageCircle} alone size={18} />
    </span>
  );
}

function Title({ notification }: { notification: Notification }) {
  const { name, said } = titleParts(notification);
  return (
    <>
      {name ? <strong class="tw:font-semibold">{name}</strong> : null}
      <span class={name ? "tw:block" : "tw:font-semibold"}>{said}</span>
    </>
  );
}

interface NewsLineProps {
  notification: Notification;
  now: Date;
  step: number;
  onOpen: () => void;
}

export function NewsLine({ notification, now, step, onOpen }: NewsLineProps) {
  const { icon, went } = markOf(notification);
  const stands = standing(notification, now);
  const look = agentLook(notification);
  const askAgent = () => {
    onOpen();
    if (look) openAgent(look);
  };
  return (
    <li class={`${LINE}${notification.is_read ? "" : " aa-new"}`} style={{ "--aa-step": step }}>
      <span class={TILE} aria-hidden="true">
        <ServiceTile service={notification.service} />
        <span class={`${MARK} aa-went-${went}`}>
          <Icon of={icon} alone size={10} />
        </span>
      </span>
      <div class="tw:min-w-0">
        <a class={OPEN} href={notification.href} onClick={onOpen}>
          <Title notification={notification} />
        </a>
        {notification.more ? <p class={MORE}>{notification.more}</p> : null}
        <p class={`${FOOT} tw:mb-0`}>
          {stands ? (
            <span class={`${STANDING} aa-is-${notification.state}`}>
              {notification.state === "going_on" ? `${stands}, ${lasted(notification, now.getTime())} so far` : stands}
            </span>
          ) : null}
          <span class={GO} aria-hidden="true">
            {notification.action}
            <Icon of={ArrowRight} />
          </span>
          {look ? (
            <button type="button" class={AGENT} onClick={askAgent}>
              <Icon of={MessageCircle} size={13} />
              Ask the agent why
            </button>
          ) : null}
        </p>
      </div>
      <span class={WHEN}>
        <time datetime={notification.at} title={new Date(notification.at).toLocaleString("en-GB")}>
          {readAgo(notification.at, now.getTime())}
        </time>
        {notification.is_read ? null : (
          <span class={`${NEW}${notification.tone === "bad" ? " aa-bad" : ""}`} role="img" aria-label="New" />
        )}
      </span>
    </li>
  );
}

function useRunning(since: string): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return spanWords((now - Date.parse(since)) / 1000);
}

/** Something the reader started, or opened while it ran, that hasn't ended, with its time running. */
export function UnderWayLine({ going, onOpen }: { going: UnderWay; onOpen: () => void }) {
  const running = useRunning(going.at);
  return (
    <li class={`${LINE} aa-bell-under-way tw:items-center`}>
      <span class={TILE} aria-hidden="true">
        <ServiceTile service={going.service} />
        <span class={PING} />
      </span>
      <a class={`${OPEN} tw:font-medium`} href={going.href} onClick={onOpen}>
        {going.title}
      </a>
      <span class={`${WHEN} tw:inline-flex tw:items-center tw:gap-1.5`}>
        {running}
        {going.can_drop ? (
          <button
            type="button"
            class={LET_GO}
            aria-label={`Don't tell me when ${going.title} ends`}
            title="Don't tell me when it ends"
            onClick={() => void letGoOf(going.id).catch(() => {})}
          >
            <Icon of={X} alone size={13} />
          </button>
        ) : null}
      </span>
    </li>
  );
}
