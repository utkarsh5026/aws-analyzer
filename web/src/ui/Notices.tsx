/**
 * The notices in the corner when a command finishes, or fails, while you're on another tab: the service, the call,
 * how long it took and a button to its tab. Each goes by itself after a few seconds, or when its tab is opened.
 */

import { ArrowRight, X } from "lucide-preact";
import { duration } from "../lib/progress";
import { catalog } from "../state";
import { dismissNotice, type Notice, notices } from "../tabActivity";
import { Icon } from "./Icon";

function NoticeCard({ notice }: { notice: Notice }) {
  const service = catalog.value?.services.find((each) => each.key === notice.service);
  const isFailed = notice.state === "failed";
  return (
    <li class={`aa-notice${isFailed ? " aa-bad" : ""}`}>
      {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={20} height={20} /> : null}
      <div class="aa-notice-text">
        <strong>{isFailed ? "Failed" : "Ready to look at"}</strong>
        <code>{notice.call}</code>
        <span>
          {isFailed ? `Stopped with an error after ${duration(notice.seconds)}` : `Took ${duration(notice.seconds)}`}
        </span>
        <a class="aa-notice-go" href={notice.target} onClick={() => dismissNotice(notice.id)}>
          {isFailed ? "See why" : "Open its tab"}
          <Icon of={ArrowRight} />
        </a>
      </div>
      <button type="button" class="aa-ghost" aria-label="Dismiss" onClick={() => dismissNotice(notice.id)}>
        <Icon of={X} alone />
      </button>
    </li>
  );
}

export function Notices() {
  const showing = notices.value;
  return (
    <ul class="aa-notices" aria-live="polite" aria-label="Commands that finished">
      {showing.map((notice) => (
        <NoticeCard key={notice.id} notice={notice} />
      ))}
    </ul>
  );
}
