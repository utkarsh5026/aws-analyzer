/**
 * The bar's What's new button, always there, with a dot after an upgrade until its page is opened: what came since the
 * version before. Nothing opens by itself, so nothing covers what the reader came for.
 */

import { Gift } from "lucide-preact";
import { VERSION } from "../../api/client";
import { WHATS_NEW_PAGE, whatsNewRoute } from "../../lib/whatsNew";
import { currentRoute, openInNewTab, update } from "../../state";
import { Icon } from "../Icon";
import { isPlainClick } from "../TabStrip";

const BUTTON = [
  "aa-news-button tw:relative tw:grid tw:place-items-center tw:w-8 tw:h-8 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-surface tw:[&:is(html_*)]:text-ink tw:hover:border-accent tw:[&.aa-here]:border-accent",
  "tw:[&.aa-here]:bg-accent-soft",
].join(" ");
const DOT = [
  "aa-news-dot tw:absolute tw:-top-1 tw:-right-1 tw:w-2.5 tw:h-2.5 tw:rounded-full tw:bg-accent tw:border-2",
  "tw:border-paper",
].join(" ");

/** Opens the page in a tab of its own, so it doesn't take the place of what's being read. */
function openNews(event: MouseEvent, target: string) {
  if (!isPlainClick(event)) return;
  event.preventDefault();
  openInNewTab(target);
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
        title={waiting ? `Updated to ${VERSION}: see what's new` : "What's new"}
        onClick={(event) => openNews(event, target)}
      >
        <Icon of={Gift} alone size={16} />
        {waiting ? <span class={DOT} aria-hidden="true" /> : null}
      </a>
    </div>
  );
}
