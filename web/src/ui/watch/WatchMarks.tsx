/**
 * The watched things from everywhere else on the page: the tab pinned beside Home, Home's line with a dot for each,
 * and the notices when one starts needing attention or comes back.
 */

import { ArrowRight, Eye, X } from "lucide-preact";
import type { WatchState } from "../../api/watch";
import { failingTiles, headline, homeLine, WATCH_PAGE } from "../../lib/watch";
import { markRead } from "../../notifications";
import { catalog } from "../../state";
import { dismissWatchNotice, type WatchNotice, wall, watchNotices } from "../../watch";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { NOTICE, NOTICE_GO, NOTICE_TEXT } from "../noticeLook";

const WATCH_HREF = `#/${WATCH_PAGE}`;

const DOT = [
  "aa-watch-dot tw:inline-block tw:flex-none tw:w-2 tw:h-2 tw:rounded-[50%] tw:bg-line-2",
  "tw:[&.aa-is-ok]:bg-ok tw:[&.aa-is-quiet]:bg-ok tw:[&.aa-is-warn]:bg-warn tw:[&.aa-is-bad]:bg-bad",
].join(" ");
const COUNT = [
  "aa-watch-count tw:flex-none tw:min-w-4.5 tw:h-4.5 tw:px-1 tw:rounded-full tw:bg-bad tw:text-surface tw:grid",
  "tw:[place-items:center] tw:text-[.7rem] tw:font-semibold tw:leading-none",
].join(" ");
const TAB = [
  "aa-tab aa-tab-watch tw:flex tw:items-center tw:flex-none tw:h-[34px] tw:border tw:border-transparent",
  "tw:border-b-0 tw:[border-radius:8px_8px_0_0] tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-page",
  "tw:[&.aa-on]:border-line",
].join(" ");
const TAB_LINK = [
  "aa-tab-link tw:flex tw:items-center tw:gap-2 tw:self-stretch tw:px-3 tw:text-muted tw:no-underline",
  "tw:text-[.84rem] tw:[.aa-tab.aa-on_&]:text-ink tw:[.aa-tab.aa-on_&]:font-semibold",
].join(" ");
const HOME = [
  "aa-watch-home tw:flex tw:items-center tw:gap-3 tw:w-fit tw:mx-auto tw:py-1.5 tw:px-3.5 tw:border tw:border-line",
  "tw:rounded-full tw:bg-surface tw:text-ink tw:no-underline tw:text-[.88rem] tw:hover:border-accent",
  "tw:[&.aa-bad]:[border-color:var(--bad)]",
].join(" ");

/** A watched thing's state as a dot. */
export function StateDot({ state, title }: { state: WatchState; title?: string }) {
  return <span class={`${DOT} aa-is-${state}`} title={title} aria-hidden="true" />;
}

/** The mark on the Watch tab: how many things need attention in red, else a green dot while everything is fine. */
function TabState() {
  const failing = failingTiles(wall.value).length;
  if (failing) return <span class={COUNT}>{failing}</span>;
  const tiles = wall.value?.tiles ?? [];
  if (!tiles.length) return null;
  const uneasy = tiles.find((tile) => ["warn", "unread", "reading"].includes(tile.reading.state));
  return <StateDot state={uneasy?.reading.state ?? "ok"} />;
}

/** The Watch tab, pinned beside Home: it can't be closed. */
export function WatchTab({ isOn }: { isOn: boolean }) {
  const now = wall.value;
  return (
    <div class={`${TAB}${isOn ? " aa-on" : ""}`}>
      <a
        role="tab"
        aria-selected={isOn}
        href={WATCH_HREF}
        class={TAB_LINK}
        title={now ? headline(now) : "The things you keep an eye on"}
      >
        <Icon of={Eye} alone size={16} />
        <span>Watch</span>
        <TabState />
      </a>
    </div>
  );
}

/** Home's line about the watched things, with a dot for each; it opens the wall. */
export function WatchHomeLine() {
  const line = homeLine(wall.value);
  if (!line) return null;
  return (
    <a class={`${HOME}${failingTiles(wall.value).length ? " aa-bad" : ""}`} href={WATCH_HREF}>
      <Icon of={Eye} alone />
      <span>{line}</span>
      <span class="tw:flex tw:items-center tw:gap-1.5">
        {wall.value?.tiles.map((tile) => (
          <StateDot key={tile.id} state={tile.reading.state} title={`${tile.shown}: ${tile.reading.says}`} />
        ))}
      </span>
      <Icon of={ArrowRight} alone />
    </a>
  );
}

function WatchNoticeCard({ notice }: { notice: WatchNotice }) {
  const close = () => {
    dismissWatchNotice(notice.id);
    if (notice.kept) markRead([notice.kept]);
  };
  const service = catalog.value?.services.find((each) => each.key === notice.service);
  return (
    <li class={`${NOTICE} aa-watch-notice${notice.tone === "bad" ? " aa-bad" : ""}`}>
      {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={20} height={20} /> : null}
      <div class={NOTICE_TEXT}>
        <strong>{notice.title}</strong>
        <span>{notice.more}</span>
        {notice.isNews ? (
          <a class={NOTICE_GO} href={WATCH_HREF} onClick={close}>
            Open Watch
            <Icon of={ArrowRight} />
          </a>
        ) : null}
      </div>
      <button type="button" class={GHOST} aria-label="Dismiss" onClick={close}>
        <Icon of={X} alone />
      </button>
    </li>
  );
}

/** The notices about watched things, above the finished commands' in the corner. */
export function WatchNotices() {
  return (
    <>
      {watchNotices.value.map((notice) => (
        <WatchNoticeCard key={notice.id} notice={notice} />
      ))}
    </>
  );
}
