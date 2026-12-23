/**
 * The bar's What's new button, always there, and the card under it after an upgrade: the version now running, how many
 * changes came with it, the first few by name and the way to the rest. Opening the page or closing the card remembers
 * the version, so each upgrade is told once.
 */

import { ArrowRight, Gift, X } from "lucide-preact";
import { VERSION } from "../../api/client";
import type { WhatsNew } from "../../api/whatsNew";
import {
  countChanges,
  highlights,
  releasesBrought,
  type Update,
  WHATS_NEW_PAGE,
  whatsNewAddress,
  whatsNewRoute,
} from "../../lib/whatsNew";
import { currentRoute, openInNewTab, sawUpdate, update } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { isPlainClick } from "../TabStrip";
import { useRead } from "../useRead";
import { ChangeMark, Line } from "./parts";

const BUTTON = [
  "aa-news-button tw:relative tw:grid tw:place-items-center tw:w-8 tw:h-8 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-surface tw:[&:is(html_*)]:text-ink tw:hover:border-accent tw:[&.aa-here]:border-accent",
  "tw:[&.aa-here]:bg-accent-soft",
].join(" ");
const DOT = [
  "aa-news-dot tw:absolute tw:-top-1 tw:-right-1 tw:w-2.5 tw:h-2.5 tw:rounded-full tw:bg-accent tw:border-2",
  "tw:border-paper",
].join(" ");
const CARD = [
  "aa-news-card tw:absolute tw:right-0 tw:top-[calc(100%_+_10px)] tw:z-30 tw:w-[min(380px,90vw)] tw:py-3.5 tw:px-4",
  "tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:text-ink tw:text-[.86rem]",
  "tw:[box-shadow:0_10px_28px_rgba(43,38,34,.14)] tw:dark:[box-shadow:0_10px_28px_rgba(0,0,0,.45)]",
  "tw:[animation:aa-notice-in_.25s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const CARD_LIST = [
  "aa-news-list tw:flex tw:flex-col tw:gap-2 tw:my-3 tw:mx-0 tw:p-0 tw:list-none tw:[&_li]:grid",
  "tw:[&_li]:grid-cols-[22px_minmax(0,1fr)] tw:[&_li]:gap-2.5 tw:[&_li]:items-start tw:[&_img]:rounded-[4px]",
  "tw:[&_strong]:font-normal",
].join(" ");
const OPEN = [
  "aa-news-open tw:inline-flex tw:items-center tw:gap-1 tw:font-semibold tw:no-underline tw:hover:underline",
].join(" ");

/** 'aws-analyzer: 12 changes since 0.83.0', or without the version before when it isn't known. */
function changesText(count: number, since: string): string {
  const changes = `${count} ${count === 1 ? "change" : "changes"}`;
  return since ? `${changes} since ${since}, the version you had` : `${changes} in this version`;
}

/** Opens the page in a tab of its own, so it doesn't take the place of what's being read. */
function openNews(event: MouseEvent, target: string) {
  if (!isPlainClick(event)) return;
  event.preventDefault();
  openInNewTab(target);
}

function UpdateCard({ since }: Update) {
  const { data } = useRead<WhatsNew>(whatsNewAddress(since));
  const brought = data ? releasesBrought(data) : [];
  const target = whatsNewRoute(since);
  return (
    <section class={CARD} aria-label="aws-analyzer was updated">
      <div class="tw:flex tw:items-start tw:gap-3">
        <div class="tw:flex-1" role="status">
          <strong class="tw:block tw:text-[1rem]">{`Updated to ${VERSION}`}</strong>
          {brought.length ? <span class="tw:text-muted">{changesText(countChanges(brought), since)}</span> : null}
        </div>
        <button type="button" class={GHOST} aria-label="Dismiss" onClick={sawUpdate}>
          <Icon of={X} alone />
        </button>
      </div>
      <ul class={CARD_LIST}>
        {highlights(brought).map((change, place) => (
          <li key={`${place}-${change.service}`}>
            <ChangeMark about={change.service} />
            <span>
              <Line parts={change.headline} />
            </span>
          </li>
        ))}
      </ul>
      <a class={OPEN} href={target} onClick={(event) => openNews(event, target)}>
        See what's new
        <Icon of={ArrowRight} />
      </a>
    </section>
  );
}

export function UpdateNews() {
  const waiting = update.value;
  const isHere = currentRoute().service === WHATS_NEW_PAGE;
  const target = whatsNewRoute(waiting?.since ?? "");
  return (
    <div class="aa-news tw:relative tw:flex-none">
      <a
        class={`${BUTTON}${isHere ? " aa-here" : ""}`}
        href={target}
        aria-label={waiting ? `What's new in ${VERSION}, not looked at yet` : "What's new"}
        aria-current={isHere ? "page" : undefined}
        title="What's new"
        onClick={(event) => openNews(event, target)}
      >
        <Icon of={Gift} alone size={16} />
        {waiting ? <span class={DOT} aria-hidden="true" /> : null}
      </a>
      {waiting && !isHere ? <UpdateCard since={waiting.since} /> : null}
    </div>
  );
}
