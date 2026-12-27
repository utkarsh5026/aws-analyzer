/**
 * A page the agent made, as a card under its answer: a small picture of the page itself, its title, and a click opens
 * it beside the conversation (`onOpen`), or over the whole window where there's no room beside (the Ask drawer).
 */

import { useState } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { versionWords } from "../../lib/artifacts";
import { ArtifactFrame, FullWindow } from "./ArtifactFrame";

const CARD = [
  "aa-artifact-card tw:grid tw:grid-cols-[104px_minmax(0,1fr)] tw:gap-3.5 tw:items-center tw:w-full tw:max-w-[440px]",
  "tw:p-2 tw:text-left tw:cursor-pointer tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:text-ink",
  "tw:[&:is(html_*)]:[font:inherit] tw:hover:border-accent tw:[&.aa-open]:border-accent",
].join(" ");
/** The page drawn 1000 pixels wide, then shrunk to the card's picture (104 by 72). */
const PICTURE = "tw:relative tw:block tw:w-[104px] tw:h-[72px] tw:rounded-lg tw:overflow-hidden tw:bg-paper-2";
const SHRUNK = "tw:absolute tw:top-0 tw:left-0 tw:w-[1000px] tw:h-[693px] tw:origin-top-left tw:[scale:.104]";

export function ArtifactCard({
  page,
  isOpen,
  onOpen,
}: {
  page: AgentPageInfo;
  isOpen: boolean;
  onOpen: ((page: AgentPageInfo) => void) | undefined;
}) {
  const [isFull, setIsFull] = useState(false);
  return (
    <>
      <button
        type="button"
        class={`${CARD}${isOpen ? " aa-open" : ""}`}
        aria-pressed={onOpen ? isOpen : undefined}
        onClick={() => (onOpen ? onOpen(page) : setIsFull(true))}
      >
        <span class={PICTURE}>
          <span class={SHRUNK}>
            <ArtifactFrame page={page} isPicture />
          </span>
        </span>
        <span class="tw:min-w-0">
          <span class="tw:block tw:font-medium tw:leading-[1.35]">{page.title}</span>
          <span class="tw:block tw:mt-0.5 tw:text-muted tw:text-[.84rem]">
            {page.version > 1
              ? `Version ${page.version}: ${versionWords(page)}`
              : isOpen
                ? "Open beside this"
                : "Open the artifact"}
          </span>
        </span>
      </button>
      {isFull ? <FullWindow page={page} onClose={() => setIsFull(false)} /> : null}
    </>
  );
}
