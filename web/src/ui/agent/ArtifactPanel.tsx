/**
 * The panel beside the conversation that shows an artifact: its title, Download, Full window and Close over the page,
 * and, while one is being made, what the agent has done and is doing. useArtifact says what it shows: a page opens by
 * itself when its answer comes, unless the panel was closed while it was being made.
 */

import { Check, Maximize2, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { AgentPageInfo } from "../../api/agent";
import { freshPage, isMaking, type Making, makingOf } from "../../lib/artifacts";
import { Icon } from "../Icon";
import { GHOST, SHINE, SPIN } from "../look";
import { ARTIFACT_HEAD, ARTIFACT_TITLE, ArtifactFrame, DownloadPage, FullWindow } from "./ArtifactFrame";
import type { Conversation } from "./useConversation";

/** It reaches the page's top, right and bottom edges, past the padding of App.tsx's MAIN. */
const PANEL = [
  "aa-artifact tw:sticky tw:top-[var(--bar)] tw:self-start tw:flex tw:flex-col tw:min-w-0",
  "tw:h-[calc(100vh_-_var(--bar))] tw:-mt-7 tw:-mb-20 tw:-mr-[clamp(18px,3vw,44px)]",
  "tw:border-l tw:border-line tw:bg-surface",
  "tw:[animation:aa-ag-reveal_.25s_ease-out] tw:motion-reduce:[animation:none]",
].join(" ");
const LINE = "tw:flex tw:items-start tw:gap-3 tw:text-[.95rem]";
const MARK = "tw:grid tw:place-items-center tw:flex-none tw:w-5 tw:h-6";

/** What the panel shows, null when it's closed. */
export interface ShownArtifact {
  page: AgentPageInfo | null;
  making: Making | null;
  open: (page: AgentPageInfo) => void;
  close: () => void;
}

export function useArtifact(conversation: Conversation, session: string): ShownArtifact {
  const { turns, fresh, asking } = conversation;
  const [page, setPage] = useState<AgentPageInfo | null>(null);
  const [closedJob, setClosedJob] = useState("");
  const [lastJob, setLastJob] = useState("");
  const job = asking?.job ?? "";
  const made = freshPage(turns, fresh);

  useEffect(() => {
    if (job) setLastJob(job);
  }, [job]);
  useEffect(() => {
    if (made && (!lastJob || lastJob !== closedJob)) setPage(made);
  }, [made?.id]);
  useEffect(() => {
    if (page && !turns.some((turn) => turn.pages.some((each) => each.id === page.id))) setPage(null);
  }, [session, turns]);

  const making = asking && job !== closedJob && isMaking(asking.work) ? makingOf(asking.work) : null;
  const close = () => {
    setClosedJob(job);
    setPage(null);
  };
  return { page, making, open: setPage, close };
}

function MakingPage({ making }: { making: Making }) {
  return (
    <div class="aa-artifact-making tw:flex-1 tw:min-h-0 tw:overflow-auto tw:py-14 tw:px-[clamp(24px,5vw,72px)]">
      <h3 class="tw:m-0 tw:mb-5 tw:text-[1.6rem] tw:font-semibold tw:leading-[1.2]">{making.title}</h3>
      <ol class="tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-2.5" aria-live="polite">
        {making.done.map((line, index) => (
          <li key={index} class={`${LINE} tw:text-muted`}>
            <span class={`${MARK} tw:text-ok`}>
              <Icon of={Check} alone />
            </span>
            {line}
          </li>
        ))}
        <li class={LINE}>
          <span class={MARK}>
            <span class={SPIN} aria-hidden="true" />
          </span>
          <span class={SHINE}>{making.now}</span>
        </li>
      </ol>
    </div>
  );
}

export function ArtifactPanel({ shown }: { shown: ShownArtifact }) {
  const { page, making, close } = shown;
  const [isFull, setIsFull] = useState(false);
  if (!page && !making) return null;
  return (
    <aside class={PANEL} aria-label="Artifact">
      <header class={ARTIFACT_HEAD}>
        <h2 class={ARTIFACT_TITLE}>{making ? "Artifact" : page?.title}</h2>
        {page && !making ? (
          <>
            <DownloadPage page={page} />
            <button type="button" class={GHOST} onClick={() => setIsFull(true)}>
              <Icon of={Maximize2} />
              Full window
            </button>
          </>
        ) : null}
        <button type="button" class={GHOST} onClick={close} aria-label="Close the artifact">
          <Icon of={X} alone />
        </button>
      </header>
      {making ? <MakingPage making={making} /> : null}
      {page && !making ? (
        <div class="tw:flex-1 tw:min-h-0">
          <ArtifactFrame page={page} />
        </div>
      ) : null}
      {page && isFull ? <FullWindow page={page} onClose={() => setIsFull(false)} /> : null}
    </aside>
  );
}
