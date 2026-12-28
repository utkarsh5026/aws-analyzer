/**
 * The corner, where Nim tells what happened out of sight: a command that finished or failed on another tab, something
 * you started that ended (a call, an execution, an answer), and a watched thing that started failing or came back
 * (watch/WatchMarks.tsx). Nim is there for each, and takes it as it deserves (lib/cornerNews.ts). Good news goes by
 * itself after a few seconds, a failure stays until it's looked at, and all of it is kept behind the bell
 * (notifications/Bell.tsx).
 */

import { ArrowRight, X } from "lucide-preact";
import type { Notification } from "../api/notifications";
import {
  newsOfCommand,
  newsOfStarted,
  newsOfWatched,
  newsThatMatters,
  type Reaction,
  reactionTo,
} from "../lib/cornerNews";
import { duration } from "../lib/progress";
import { dismissTold, isBellOpen, markRead, toldNow } from "../notifications";
import { catalog, mascotShown } from "../state";
import { dismissNotice, type Notice, notices } from "../tabActivity";
import { watchNotices } from "../watch";
import { Icon } from "./Icon";
import { GHOST } from "./look";
import { useNotices } from "./motion";
import { LiveNim } from "./nim/LiveNim";
import { MoodIcon } from "./nim/MoodIcon";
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
    <li class={`${NOTICE} aa-told-card${isBad ? " aa-bad" : ""}`}>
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

/** Nim beside the notices, taking the news that matters most; a plain icon while the mascot is off. */
function CornerNim({ reaction, news }: { reaction: Reaction; news: string }) {
  const { mood, gesture } = reaction;
  if (!mascotShown.value) return <MoodIcon mood={mood || "napping"} />;
  return (
    <LiveNim key={mood} mood={mood} size={NIM_PX} isTold={mood === "relieved"} greeting={{ key: news, gesture }} />
  );
}

/** The notices as a list. */
function NoticeList() {
  return (
    <ul class={NOTICES} aria-live="polite" aria-label="Notices">
      <WatchNotices />
      {toldNow.value.map((news) => (
        <ToldCard key={news.id} news={news} />
      ))}
      {notices.value.map((notice) => (
        <NoticeCard key={notice.id} notice={notice} />
      ))}
    </ul>
  );
}

/** The corner: Nim, and what it has to tell as cards beside it, while the bell's list is shut. */
export function Notices() {
  const showing = isBellOpen.value
    ? []
    : [
        ...toldNow.value.map(newsOfStarted),
        ...watchNotices.value.map(newsOfWatched),
        ...notices.value.map(newsOfCommand),
      ];
  const corner = useNotices(showing.map((news) => news.key).join("\n"), ".aa-notice, .aa-notices-nim");
  const news = newsThatMatters(showing);
  if (!news) return null;
  return (
    <div ref={corner} class={CORNER}>
      <span class="aa-notices-nim tw:flex-none tw:mb-1 tw:[pointer-events:auto]">
        <CornerNim reaction={reactionTo(news)} news={news.key} />
      </span>
      <NoticeList />
    </div>
  );
}
