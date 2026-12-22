/**
 * The notices in the corner when a command finishes, or fails, while you're on another tab: the service, the call,
 * how long it took and a button to its tab. Each goes by itself after a few seconds, or when its tab is opened.
 */

import { ArrowRight, X } from "lucide-preact";
import { duration } from "../lib/progress";
import { catalog } from "../state";
import { dismissNotice, NOTICE_SECONDS, type Notice, notices } from "../tabActivity";
import { Icon } from "./Icon";
import { GHOST } from "./look";

const NOTICE = [
  "aa-notice tw:relative tw:overflow-hidden tw:flex tw:items-start tw:gap-2.5 tw:py-[11px] tw:px-3 tw:[pointer-events:auto] tw:border",
  "tw:border-line tw:border-l-3 tw:border-l-accent tw:rounded-[10px] tw:bg-surface",
  "tw:[box-shadow:0_10px_28px_rgba(43,38,34,.14)] tw:[animation:aa-notice-in_.25s_ease_both]",
  "tw:[:root[data-theme='dark']_&]:[box-shadow:0_10px_28px_rgba(0,0,0,.45)] tw:[&.aa-bad]:border-l-bad",
  "tw:[&_img]:flex-none tw:[&_img]:mt-0.5 tw:[&_img]:rounded-sm tw:motion-reduce:[animation:none]",
].join(" ");
const NOTICE_TEXT = [
  "aa-notice-text tw:flex tw:flex-1 tw:flex-col tw:gap-[1px] tw:min-w-0 tw:text-[.82rem]",
  "tw:[&_strong]:text-[.86rem] tw:[.aa-notice.aa-bad_&_strong]:text-bad tw:[&_code]:overflow-hidden",
  "tw:[&_code]:text-ellipsis tw:[&_code]:whitespace-nowrap tw:[&_code]:[font:.78rem_var(--mono)]",
  "tw:[&_>_span]:text-muted",
].join(" ");
const NOTICE_GO = [
  "aa-notice-go tw:inline-flex tw:items-center tw:gap-1 tw:mt-1 tw:text-accent tw:font-semibold",
  "tw:no-underline tw:hover:underline",
].join(" ");
const NOTICES = [
  "aa-notices tw:fixed tw:right-4.5 tw:bottom-4.5 tw:z-35 tw:flex tw:flex-col tw:gap-2",
  "tw:w-[min(360px,calc(100vw_-_32px))] tw:m-0 tw:p-0 tw:list-none tw:pointer-events-none",
].join(" ");

function NoticeCard({ notice }: { notice: Notice }) {
  const service = catalog.value?.services.find((each) => each.key === notice.service);
  const isFailed = notice.state === "failed";
  return (
    <li class={`${NOTICE}${isFailed ? " aa-bad" : ""}`}>
      {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={20} height={20} /> : null}
      <div class={NOTICE_TEXT}>
        <strong>{isFailed ? "Failed" : "Ready to look at"}</strong>
        <code>{notice.call}</code>
        <span>
          {isFailed ? `Stopped with an error after ${duration(notice.seconds)}` : `Took ${duration(notice.seconds)}`}
        </span>
        <a class={NOTICE_GO} href={notice.target} onClick={() => dismissNotice(notice.id)}>
          {isFailed ? "See why" : "Open its tab"}
          <Icon of={ArrowRight} />
        </a>
      </div>
      <button type="button" class={GHOST} aria-label="Dismiss" onClick={() => dismissNotice(notice.id)}>
        <Icon of={X} alone />
      </button>
      <span class="aa-notice-time" style={{ "--aa-lasts": `${NOTICE_SECONDS}s` }} aria-hidden="true" />
    </li>
  );
}

export function Notices() {
  const showing = notices.value;
  return (
    <ul class={NOTICES} aria-live="polite" aria-label="Commands that finished">
      {showing.map((notice) => (
        <NoticeCard key={notice.id} notice={notice} />
      ))}
    </ul>
  );
}
