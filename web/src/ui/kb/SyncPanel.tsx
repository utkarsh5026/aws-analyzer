/**
 * Each data source of a knowledge base with how many of its files are synced, what its next sync has to do, and the
 * button that starts it (server/kb_sync_start.py). Nothing starts until it's clicked. A sync that's running, started
 * here or anywhere else, is followed until it ends: how many files it has looked at, added, updated, removed and
 * failed on, then what it came to. The AWS CLI command that does the same is folded under each.
 */

import { RefreshCw } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError, api } from "../../api/client";
import { type SyncLook, type SyncStep, syncAccessAddress, syncAddress, syncLookAddress } from "../../api/kb";
import { type JobAccess, jobAccess } from "../../api/preflight";
import { CopyButton } from "../../blocks/actions";
import { changedAgo } from "../../lib/ago";
import { FILES_TAB, kbPage } from "../../lib/kbPages";
import { followEvery, planWords, stepsShown, syncCounts, syncedWords } from "../../lib/kbSyncs";
import { duration } from "../../lib/progress";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { JobAccessParts, TryAnyway } from "../JobCheck";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, SPIN, STATUS } from "../look";
import { SmallTrouble } from "../nim/Said";
import { KeepMePosted } from "../notifications/KeepMePosted";
import { BUTTON } from "../overview/Parts";
import { forgetReads } from "../useRead";
import { forgetFiles } from "./useFiles";

const CONFLICT = 409;
const KB_READS = "api/bedrock_kb/";

const ROW = "aa-kb-sync-row tw:py-3 tw:border-t tw:border-t-line tw:first:border-t-0 tw:first:pt-1";
const LINE = "tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:gap-4 tw:items-center";
const COMMAND = [
  "aa-kb-sync-command tw:mt-2 tw:text-[.8rem] tw:text-muted tw:[&_summary]:cursor-pointer tw:[&_div]:flex",
  "tw:[&_div]:items-center tw:[&_div]:gap-2 tw:[&_div]:mt-1.5 tw:[&_code]:flex-1 tw:[&_code]:min-w-0",
  "tw:[&_code]:py-1 tw:[&_code]:px-2 tw:[&_code]:rounded-md tw:[&_code]:bg-paper tw:[&_code]:text-ink",
  "tw:[&_code]:[font:.76rem_var(--mono)] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const TRACK = "aa-kb-sync-track tw:relative tw:h-1.5 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden";
const FILL = [
  "tw:absolute tw:inset-y-0 tw:left-0 tw:w-full tw:rounded-[3px] tw:bg-accent tw:[transform-origin:left]",
  "tw:motion-safe:[transition:scale_.6s_ease-out]",
].join(" ");
const LOOK = ["aa-kb-sync-look tw:mt-2.5 tw:py-3 tw:px-3.5 tw:rounded-lg tw:bg-paper"].join(" ");
const COUNTS = [
  "tw:flex tw:flex-wrap tw:gap-x-6 tw:gap-y-2 tw:mt-2.5 tw:mb-0 tw:[&_dt]:text-muted tw:[&_dt]:text-[.74rem]",
  "tw:[&_dd]:m-0 tw:[&_dd]:font-semibold tw:[&_dd]:[font-variant-numeric:tabular-nums]",
].join(" ");

function wordsOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** Every page of a knowledge base is read afresh after a sync starts or ends. */
function forgetKb(kb: string): void {
  forgetReads(KB_READS);
  forgetFiles(kb);
}

/** One data source's sync: starts one, once per click, and follows the one that's running until it ends. */
function useSync(kb: string, step: SyncStep, onChanged: () => void) {
  const [look, setLook] = useState<SyncLook | null>(null);
  const [problem, setProblem] = useState("");
  const [isStarting, setStarting] = useState(false);
  const [refused, setRefused] = useState<JobAccess | null>(null);
  const [tries, setTries] = useState(0);
  const isBusy = useRef(false);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const isOver = look !== null && !look.is_running;
  const followed = look?.is_running ? look.sync.id : isOver && look.sync.id === step.running ? "" : step.running;

  const start = async (isAnyway = false) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setStarting(true);
    setProblem("");
    setRefused(null);
    try {
      const access = isAnyway ? null : await jobAccess(syncAccessAddress(kb, step.data_source_id));
      if (access?.state === "blocked") {
        setRefused(access);
        return;
      }
      setLook(await api<SyncLook>(syncAddress(kb), { data_source: step.data_source_id }));
      forgetKb(kb);
      changed.current();
    } catch (failure) {
      setProblem(wordsOf(failure));
      if (failure instanceof ApiError && failure.status === CONFLICT) {
        forgetKb(kb);
        changed.current();
      }
    } finally {
      isBusy.current = false;
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!followed) return;
    let isGone = false;
    let timer = 0;
    const began = Date.now();
    const ask = async () => {
      try {
        const seen = await api<SyncLook>(syncLookAddress(kb, step.data_source_id, followed));
        if (!seen.is_running) forgetKb(kb);
        if (isGone) return;
        setLook(seen);
        if (seen.is_running) timer = window.setTimeout(ask, followEvery(Date.now() - began));
        else changed.current();
      } catch (failure) {
        if (!isGone) setProblem(`Couldn't follow the sync, which goes on in Bedrock: ${wordsOf(failure)}`);
      }
    };
    ask();
    return () => {
      isGone = true;
      window.clearTimeout(timer);
    };
  }, [followed, tries]);

  const followAgain = () => {
    setProblem("");
    setTries(tries + 1);
  };
  return { look, problem, refused, isStarting, followed, start, followAgain };
}

function Bar({ share, label }: { share: number; label: string }) {
  return (
    <div class={TRACK} role="img" aria-label={label}>
      <i class={FILL} style={{ scale: `${Math.min(1, Math.max(0, share))} 1` }} />
    </div>
  );
}

/** A sync as it stands: the sentence, the bar while it's going, and its counts. */
function Look({ look, kb }: { look: SyncLook; kb: string }) {
  const { sync, verdict } = look;
  const showsBar = look.is_running && look.expected;
  return (
    <div class={`${LOOK} aa-tone-${verdict.tone || "plain"}`} role="status">
      <p class="tw:m-0 tw:font-semibold tw:text-[.92rem]">{verdict.headline}</p>
      <p class="tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.84rem]">{verdict.detail}</p>
      {showsBar ? (
        <div class="tw:mt-2.5">
          <Bar share={look.handled / (look.expected ?? 1)} label={verdict.headline} />
        </div>
      ) : null}
      <dl class={COUNTS}>
        {syncCounts(sync).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd class={label === "Failed" && count ? "tw:text-bad" : ""}>{count.toLocaleString("en-US")}</dd>
          </div>
        ))}
        {sync.seconds === null ? null : (
          <div>
            <dt>{look.is_running ? "Running for" : "Took"}</dt>
            <dd>{duration(sync.seconds)}</dd>
          </div>
        )}
      </dl>
      {!look.is_running && sync.failed ? (
        <p class="tw:mt-2.5 tw:mb-0 tw:text-[.84rem]">
          <a href={kbPage(kb, FILES_TAB, { state: "failed" })}>See which files failed, and why</a>
        </p>
      ) : null}
    </div>
  );
}

function SyncRow({ kb, step, onChanged }: { kb: string; step: SyncStep; onChanged: () => void }) {
  const { look, problem, refused, isStarting, followed, start, followAgain } = useSync(kb, step, onChanged);
  const { plan } = step;
  const isRunning = Boolean(followed);
  const isBusy = isStarting || isRunning;
  const synced = step.last_synced ? `last synced ${changedAgo(step.last_synced)}` : "never synced";
  return (
    <li class={ROW}>
      <div class={LINE}>
        <div class="tw:min-w-0">
          <p class="tw:m-0 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-2.5">
            <b class="aa-kb-sync-name tw:font-semibold">{step.data_source}</b>
            <span class="aa-kb-synced tw:text-[.86rem]">{syncedWords(plan)}</span>
            <span class="tw:text-muted tw:text-[.8rem]">{synced}</span>
          </p>
          {plan?.total ? (
            <div class="tw:my-2 tw:max-w-[420px]">
              <Bar share={plan.current / plan.total} label={syncedWords(plan)} />
            </div>
          ) : null}
          {isRunning ? null : <p class="aa-kb-sync-plan tw:m-0 tw:text-muted tw:text-[.84rem]">{planWords(plan)}</p>}
        </div>
        <button
          type="button"
          class={`${BUTTON}${step.needs_sync ? " aa-primary" : ""} aa-kb-sync-go tw:disabled:opacity-60 tw:disabled:cursor-default`}
          disabled={isBusy}
          aria-label={`Sync ${step.data_source} now`}
          onClick={() => start()}
        >
          {isBusy ? <span class={SPIN} aria-hidden="true" /> : <Icon of={RefreshCw} size={14} />}
          {isStarting ? "Starting…" : isRunning ? "Syncing…" : "Sync now"}
        </button>
      </div>
      {refused ? (
        <div class="aa-kb-sync-refused">
          <JobAccessParts access={refused} verb="Sync" onAgain={() => start()} />
          <div class="tw:mt-2">
            <TryAnyway onClick={() => start(true)} />
          </div>
        </div>
      ) : null}
      {look ? <Look look={look} kb={kb} /> : null}
      {followed ? (
        <p class="tw:mt-2 tw:mb-0">
          <KeepMePosted
            thing={{ kind: "sync", parts: [kb, step.data_source_id, followed] }}
            isOpened
            onEnded={onChanged}
          />
        </p>
      ) : null}
      {problem ? (
        <div class="tw:mt-2">
          <SmallTrouble class={STATUS}>{problem}</SmallTrouble>
          {isRunning ? (
            <button type="button" class={GHOST} onClick={followAgain}>
              Look again
            </button>
          ) : null}
        </div>
      ) : null}
      <details class={COMMAND}>
        <summary>Or run it yourself</summary>
        <div>
          <code>
            <CodeText text={step.command} />
          </code>
          <CopyButton text={step.command} />
        </div>
      </details>
    </li>
  );
}

interface SyncPanelProps {
  kb: string;
  steps: SyncStep[];
  /** Only the data sources a sync would change, and those synced since the tab opened. */
  onlyNeeded?: boolean;
  /** Called once a sync has started, and once it has ended: the page reads itself again. */
  onChanged: () => void;
  step?: number;
}

/** The data sources, a row each; nothing when there's none to show. */
export function SyncPanel({ kb, steps, onlyNeeded = false, onChanged, step = 2 }: SyncPanelProps) {
  const seen = useRef(new Set<string>());
  const shown = onlyNeeded ? stepsShown(steps, seen.current) : steps;
  for (const each of shown) seen.current.add(each.data_source_id);
  if (!shown.length) return null;
  return (
    <section class={`${OV_PANEL} aa-kb-syncs ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label="Sync">
      <div class={OV_PANEL_HEAD}>
        <h2>Sync with your files</h2>
        <span>only what changed is indexed again; Bedrock bills the models that read it</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {shown.map((each) => (
          <SyncRow key={each.data_source_id} kb={kb} step={each} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}
