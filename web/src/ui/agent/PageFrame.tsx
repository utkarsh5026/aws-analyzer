/**
 * A page the agent designed for an answer (show_page), drawn in an <iframe> from api/agent/pages/<id>. The server
 * sends it sandboxed (agent/pages.py's PAGE_POLICY): it runs its own scripts but can't reach this page, its token or
 * the network, and the frame keeps it from going anywhere else, which is why it's never opened in a tab of its own.
 * It tells the frame its height (pageHeight), so the frame fits it; Full window shows it over the page, and Download
 * saves its HTML. The frame's colour-scheme is the page's theme, so a page that follows prefers-color-scheme matches.
 */

import { Download, LayoutTemplate, Maximize2, X } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { PAGE_SHORTEST, pageAddress, pageHeight } from "../../lib/agent";
import { resolveTheme } from "../../lib/theme";
import { themeChoice } from "../../state";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { useEscape } from "../useEscape";

const FIRST_HEIGHT = 480;
const SANDBOX = "allow-scripts allow-modals allow-downloads";
const FRAME = "aa-ag-page-frame tw:block tw:w-full tw:border-0 tw:bg-surface tw:rounded-b-xl";
const OVERLAY = [
  "aa-ag-page-full tw:fixed tw:inset-0 tw:z-50 tw:flex tw:flex-col tw:bg-page",
  "tw:[animation:aa-ag-reveal_.2s_ease-out] tw:motion-reduce:[animation:none]",
].join(" ");

function frameTheme(): string {
  return resolveTheme(themeChoice.value, matchMedia("(prefers-color-scheme: dark)").matches);
}

function kiloBytes(size: number): string {
  return size < 1024 ? `${size} B` : `${Math.round(size / 1024)} KB`;
}

/** The frame's height as the page inside it says, from the messages it posts. */
function useFrameHeight(frame: { current: HTMLIFrameElement | null }): number {
  const [height, setHeight] = useState(FIRST_HEIGHT);
  useEffect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const told = pageHeight(event.data);
      if (told !== null) setHeight(told);
    };
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  }, [frame]);
  return height;
}

function FullWindow({ page, onClose }: { page: AgentPageInfo; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div class={OVERLAY} role="dialog" aria-label={page.title}>
      <header class="tw:flex tw:items-center tw:gap-3 tw:py-2.5 tw:px-4 tw:border-b tw:border-line">
        <Icon of={LayoutTemplate} />
        <span class="tw:font-semibold tw:truncate">{page.title}</span>
        <a class={`${GHOST} tw:ml-auto tw:no-underline`} href={pageAddress(page.id, true)} download>
          <Icon of={Download} />
          Download
        </a>
        <button type="button" class={GHOST} onClick={onClose} aria-label="Close">
          <Icon of={X} alone />
        </button>
      </header>
      <iframe
        class="tw:flex-1 tw:w-full tw:border-0 tw:bg-surface"
        src={pageAddress(page.id)}
        sandbox={SANDBOX}
        title={page.title}
        style={{ colorScheme: frameTheme() }}
      />
    </div>
  );
}

/** One page the agent designed, under its answer. */
export function PageFrame({ page }: { page: AgentPageInfo }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const height = useFrameHeight(frame);
  const [full, setFull] = useState(false);
  return (
    <figure class="aa-ag-page tw:m-0 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:overflow-hidden">
      <figcaption class="tw:flex tw:items-center tw:gap-2.5 tw:py-2 tw:px-3 tw:border-b tw:border-line">
        <Icon of={LayoutTemplate} />
        <span class="tw:font-semibold tw:text-[.9rem] tw:truncate">{page.title}</span>
        <span class="tw:text-muted tw:text-[.78rem]">{kiloBytes(page.size)}</span>
        <span class="tw:ml-auto tw:flex tw:gap-1.5">
          <button type="button" class={GHOST} onClick={() => setFull(true)}>
            <Icon of={Maximize2} />
            Full window
          </button>
          <a class={`${GHOST} tw:no-underline`} href={pageAddress(page.id, true)} download>
            <Icon of={Download} />
            Download
          </a>
        </span>
      </figcaption>
      <iframe
        ref={frame}
        class={FRAME}
        src={pageAddress(page.id)}
        sandbox={SANDBOX}
        title={page.title}
        loading="lazy"
        style={{ height: `${Math.max(PAGE_SHORTEST, height)}px`, colorScheme: frameTheme() }}
      />
      {full ? <FullWindow page={page} onClose={() => setFull(false)} /> : null}
    </figure>
  );
}
