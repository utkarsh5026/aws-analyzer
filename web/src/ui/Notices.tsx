/**
 * The corner, where Nim tells what happened out of sight: a command that finished or failed on another tab, something
 * you started that ended (a call, an execution, an answer), and a watched thing that started failing or came back
 * (watch/WatchMarks.tsx). Good news goes by itself after a few seconds, a failure stays until it's looked at, and all of
 * it is kept behind the bell (notifications/Bell.tsx).
 */

import { ArrowRight, X } from "lucide-preact";
import type { Notification } from "../api/notifications";
import type { Mood } from "../lib/nim";
import { duration } from "../lib/progress";
import { dismissTold, isBellOpen, markRead, toldNow } from "../notifications";
import { catalog } from "../state";
import { dismissNotice, NOTICE_SECONDS, type Notice, notices } from "../tabActivity";
import { watchNotices } from "../watch";
import { Icon } from "./Icon";
import { GHOST } from "./look";
import { LiveNim } from "./nim/LiveNim";
import { NOTICE, NOTICE_GO, NOTICE_TEXT } from "./noticeLook";
import { WatchNotices } from "./watch/WatchMarks";

const NIM_PX = 58;

const CORNER = [
  "aa-corner tw:fixed tw:right-[calc(18px_+_var(--right-side))] tw:bottom-4.5 tw:z-35 tw:flex tw:items-end tw:gap-2.5",
  "tw:pointer-events-none tw:[html:has(.aa-artifact-change)_&]:bottom-[124px]",
  "tw:[html:has(.aa-artifact-changing)_&]:bottom-[70px]",
].join(" ");
const NOTICES = [
  "aa-notices tw:flex tw:flex-col tw:gap-2 tw:w-[min(360px,calc(100vw_-_100px))] tw:m-0 tw:p-0 tw:list-none",
].join(" ");

function NoticeCard({ notice }: { notice: Notice }) {
  const service = catalog.value?.services.find((each) => each.key === notice.service);
  const isFailed = notice.state === "failed";
  const close = () => {
    dismissNotice(notice.id);
    markRead([notice.kept]);
  };
  return (
    <li class={`${NOTICE}${isFailed ? " aa-bad" : ""}`}>
      {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={20} height={20} /> : null}
      <div class={NOTICE_TEXT}>
        <strong>{isFailed ? "Failed" : "Ready to look at"}</strong>
        <code>{notice.call}</code>
        <span>
          {isFailed ? `Stopped with an error after ${duration(notice.seconds)}` : `Took ${duration(notice.seconds)}`}
        </span>
        <a class={NOTICE_GO} href={notice.target} onClick={close}>
          {isFailed ? "See why" : "Open its tab"}
          <Icon of={ArrowRight} />
        </a>
      </div>
      <button type="button" class={GHOST} aria-label="Dismiss" onClick={close}>
        <Icon of={X} alone />
      </button>
      <span class="aa-notice-time" style={{ "--aa-lasts": `${NOTICE_SECONDS}s` }} aria-hidden="true" />
    </li>
  );
}

/** Something the reader started that ended out of sight: good news goes by itself, a failure stays. */
function ToldCard({ news }: { news: Notification }) {
  const isBad = news.tone === "bad";
  const close = () => {
    dismissTold(news.id);
    markRead([news.id]);
  };
  return (
    <li class={`${NOTICE} aa-told${isBad ? " aa-bad" : ""}`}>
      <div class={NOTICE_TEXT}>
        <strong>{news.title}</strong>
        {news.more ? <span class="tw:line-clamp-2 tw:[overflow-wrap:anywhere]">{news.more}</span> : null}
        <a class={NOTICE_GO} href={news.href} onClick={close}>
          {news.action}
          <Icon of={ArrowRight} />
        </a>
      </div>
      <button type="button" class={GHOST} aria-label="Dismiss" onClick={close}>
        <Icon of={X} alone />
      </button>
    </li>
  );
}

/** Nim beside the notices, in the weather of the worst of them; null when there are none. */
function moodOfNotices(): Mood | null {
  const tones = [
    ...toldNow.value.map((each) => each.tone),
    ...watchNotices.value.map((each) => each.tone),
    ...notices.value.map((each) => (each.state === "failed" ? "bad" : "ok")),
  ];
  if (!tones.length) return null;
  return tones.includes("bad") ? "flopped" : "cheering";
}

/** The corner: Nim, and what it has to tell as cards beside it, while the bell's list is shut. */
export function Notices() {
  if (isBellOpen.value) return null;
  const mood = moodOfNotices();
  return (
    <div class={CORNER}>
      {mood === null ? null : (
        <span class="aa-notices-nim tw:flex-none tw:mb-1 tw:[pointer-events:auto] tw:motion-safe:[animation:aa-pop_.3s_ease]">
          <LiveNim key={mood} mood={mood} size={NIM_PX} isTalking={false} />
        </span>
      )}
      <ul class={NOTICES} aria-live="polite" aria-label="Notices">
        <WatchNotices />
        {toldNow.value.map((news) => (
          <ToldCard key={news.id} news={news} />
        ))}
        {notices.value.map((notice) => (
          <NoticeCard key={notice.id} notice={notice} />
        ))}
      </ul>
    </div>
  );
}
