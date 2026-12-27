/**
 * A page the agent made (show_page), drawn in an <iframe> from api/agent/pages/<id>. The server sends it sandboxed
 * (agent/pages.py's PAGE_POLICY): it runs its own scripts but can't reach this page, its token or the network, and the
 * frame keeps it from going anywhere else, which is why it's never opened in a tab of its own. ArtifactFrame fills the
 * box it's in and scrolls inside; FullWindow shows it over the whole tab, as a modal <dialog>: the browser's top layer
 * is above the app's bar and the question box, whichever part of the page it was opened from. The frame's colour-scheme is the page's
 * theme, so a page that follows prefers-color-scheme matches.
 */

import { Download, X } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { changeableAddress, pageAddress } from "../../lib/agent";
import { resolveTheme } from "../../lib/theme";
import { themeChoice } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const SANDBOX = "allow-scripts allow-modals allow-downloads";
const PICKED_MESSAGE = "aa-picked";
const FRAME = "tw:block tw:w-full tw:h-full tw:border-0 tw:bg-surface";
export const ARTIFACT_HEAD = [
  "aa-artifact-head tw:flex tw:flex-none tw:items-center tw:gap-2 tw:h-[52px] tw:px-4 tw:border-b tw:border-line",
  "tw:bg-page",
].join(" ");
export const ARTIFACT_TITLE = "tw:m-0 tw:mr-auto tw:min-w-0 tw:truncate tw:text-[.95rem] tw:font-semibold";
const OVERLAY = [
  "aa-ag-page-full tw:fixed tw:inset-0 tw:flex tw:flex-col tw:w-screen tw:h-screen tw:max-w-none tw:max-h-none",
  "tw:m-0 tw:p-0 tw:border-0 tw:bg-page tw:text-ink",
  "tw:[animation:aa-ag-reveal_.2s_ease-out] tw:motion-reduce:[animation:none]",
].join(" ");

function frameTheme(): "light" | "dark" {
  return resolveTheme(themeChoice.value, matchMedia("(prefers-color-scheme: dark)").matches);
}

/**
 * The page with Change this on each of its parts, opened at the part this version changed. `picked` is outlined in it,
 * and `onMessage` hears what the page says (nobody checked its scripts, so whoever listens checks it).
 */
export function ChangeableFrame({
  page,
  picked,
  onMessage,
}: {
  page: AgentPageInfo;
  picked: number;
  onMessage: (message: unknown) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(onMessage);
  latest.current = onMessage;
  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow) latest.current(event.data);
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  }, []);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ kind: PICKED_MESSAGE, piece: picked }, "*");
  }, [picked, page.id]);
  return (
    <iframe
      key={page.id}
      ref={frame}
      class={FRAME}
      src={changeableAddress(page.id, page.changed)}
      sandbox={SANDBOX}
      title={page.title}
      style={{ colorScheme: frameTheme() }}
    />
  );
}

/** The page itself. `isPicture` draws it as a picture of itself: nothing in it can be reached or clicked. */
export function ArtifactFrame({ page, isPicture = false }: { page: AgentPageInfo; isPicture?: boolean }) {
  return (
    <iframe
      key={page.id}
      class={`${FRAME}${isPicture ? " tw:pointer-events-none" : ""}`}
      src={pageAddress(page.id)}
      sandbox={isPicture ? "allow-scripts" : SANDBOX}
      title={isPicture ? `A picture of ${page.title}` : page.title}
      loading={isPicture ? "lazy" : "eager"}
      tabIndex={isPicture ? -1 : 0}
      aria-hidden={isPicture}
      style={{ colorScheme: frameTheme() }}
    />
  );
}

export function DownloadPage({ page }: { page: AgentPageInfo }) {
  return (
    <a class={`${GHOST} tw:no-underline`} href={pageAddress(page.id, true)} download>
      <Icon of={Download} />
      Download
    </a>
  );
}

export function FullWindow({ page, onClose }: { page: AgentPageInfo; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} class={OVERLAY} aria-label={page.title} onClose={onClose}>
      <header class={ARTIFACT_HEAD}>
        <h2 class={ARTIFACT_TITLE}>{page.title}</h2>
        <DownloadPage page={page} />
        <button type="button" class={GHOST} onClick={onClose} aria-label="Close the full window">
          <Icon of={X} alone />
        </button>
      </header>
      <div class="tw:flex-1 tw:min-h-0">
        <ArtifactFrame page={page} />
      </div>
    </dialog>
  );
}
