/**
 * An execution's Logs tab: the logs of everything it called on one clock, live while it runs and to go back over once
 * it has ended. On top what it's doing now in a sentence, then its flow and its time, then the log. Keys: 1 and 2 for
 * the layouts, / to find, space to pause or play, l for the newest moment, Esc to close.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LiveExecution } from "../../../api/stepfunctions";
import { CopyButton } from "../../../blocks/actions";
import { executionReadAddress, executionStreamAddress } from "../../../lib/executionPage";
import { brokenSpan, type LiveRun, liveRun, type Sift, type Span, spanOfStep } from "../../../lib/liveRun";
import { leftWords, sayAt } from "../../../lib/liveWords";
import { secondsWords } from "../../../lib/machinePage";
import { type Mood, moodOfTone } from "../../../lib/nim";
import type { Route } from "../../../lib/route";
import { GHOST, OV_PANEL } from "../../look";
import { LiveNim } from "../../nim/LiveNim";
import { Trouble } from "../../nim/Said";
import { BUTTON } from "../../overview/Parts";
import { Waiting } from "../../scenes/Scene";
import { prefersStillness } from "../../stillness";
import { LiveFlow } from "./LiveFlow";
import { LiveTrack } from "./LiveTrack";
import { type Layout, LogPanel } from "./LogPanel";
import { StepDrawer } from "./StepDrawer";
import { type LiveRead, useLiveExecution } from "./useLiveExecution";
import { useWatch, type Watch } from "./useWatch";

const LAYOUT_KEY = "aa-live-logs";
const NIM_SIZE = 62;
const NO_SIFT: Sift = { words: "", onlyProblems: false };

const NOW = [
  "aa-lx-now tw:flex tw:items-center tw:gap-4 tw:min-h-[84px] tw:py-1.5 tw:px-5 tw:rounded-xl tw:border",
  "tw:border-line tw:bg-surface tw:motion-safe:[transition:background-color_.5s,border-color_.5s]",
  "tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-bad]:border-[color-mix(in_srgb,var(--bad)_35%,var(--line))]",
  "tw:[&.aa-tone-ok]:bg-[color-mix(in_srgb,var(--ok)_9%,var(--surface))]",
  "tw:[&.aa-tone-ok]:border-[color-mix(in_srgb,var(--ok)_30%,var(--line))]",
  "tw:[&.aa-tone-warn]:bg-warn-soft tw:[&.aa-tone-warn]:border-warn-ring",
].join(" ");

function rememberedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "stream" ? "stream" : "side";
  } catch {
    return "side";
  }
}

function rememberLayout(layout: Layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    return;
  }
}

function moodAt(run: LiveRun, t: number, tone: string): Mood {
  if (run.end !== null && t >= run.end) return tone === "ok" ? "cheering" : moodOfTone(tone);
  return tone ? moodOfTone(tone) : "working";
}

function Clock({ run, watch }: { run: LiveRun; watch: Watch }) {
  const t = watch.view.value;
  return (
    <div class="aa-lx-clock tw:min-w-[150px] tw:text-right">
      <b class="tw:block tw:text-[2rem] tw:leading-[1.1] tw:font-semibold tw:[letter-spacing:-.03em]">
        {t < 60 ? (
          <>
            {t.toFixed(1)}
            <small class="tw:ml-1 tw:text-[.95rem] tw:font-medium tw:text-muted tw:[letter-spacing:0]">s</small>
          </>
        ) : (
          secondsWords(t)
        )}
      </b>
      <span class="tw:text-[.78rem] tw:text-muted">{leftWords(run, t)}</span>
    </div>
  );
}

function NowPanel({ run, watch, onShowLine }: { run: LiveRun; watch: Watch; onShowLine: () => void }) {
  const t = watch.view.value;
  const { tone, headline, detail } = sayAt(run, t);
  const isOver = run.end !== null && t >= run.end;
  const hasFailed = isOver && tone === "bad";
  const mood = moodAt(run, t, tone);
  return (
    <section class={`${NOW} ${tone ? `aa-tone-${tone}` : ""}`} aria-label="What it's doing">
      <LiveNim key={mood} mood={mood} size={NIM_SIZE} />
      <div class="tw:flex-1 tw:min-w-0">
        <h2
          class={`aa-lx-headline tw:m-0 tw:text-[1.2rem] tw:font-semibold tw:leading-[1.3] tw:[letter-spacing:-.01em] ${hasFailed ? "tw:text-bad" : ""}`}
          aria-live="polite"
        >
          {headline}
        </h2>
        {detail ? <p class="tw:mt-1 tw:mb-0 tw:text-[.9rem] tw:text-muted">{detail}</p> : null}
      </div>
      {hasFailed ? (
        <div class="tw:flex tw:gap-2 tw:items-center">
          {brokenSpan(run) ? (
            <button type="button" class={`${BUTTON} aa-primary`} onClick={onShowLine}>
              Show the line
            </button>
          ) : null}
          {run.sample.redrive ? <CopyButton text={run.sample.redrive} label="Copy redrive command" /> : null}
        </div>
      ) : null}
      <Clock run={run} watch={watch} />
    </section>
  );
}

/** Scrolls to the last error of the task that broke it, and lights it up. */
function showBrokenLine(run: LiveRun, scroller: HTMLElement | null) {
  const line = brokenSpan(run)?.lines.findLast((each) => each.level === "error");
  const found = line && scroller?.querySelector(`[data-line="${CSS.escape(line.key)}"]`);
  if (!found || !scroller) return;
  const middle = found.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2;
  scroller.scrollBy({ top: middle, behavior: prefersStillness() ? "auto" : "smooth" });
  found.classList.remove("aa-lit");
  requestAnimationFrame(() => found.classList.add("aa-lit"));
}

interface Keys {
  onLayout: (layout: Layout) => void;
  onFind: () => void;
  onClose: () => void;
  watch: Watch;
}

function useKeys(keys: Keys) {
  const now = useRef(keys);
  now.current = keys;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { onLayout, onFind, onClose, watch } = now.current;
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape") onClose();
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const does: Record<string, () => void> = {
        "1": () => onLayout("side"),
        "2": () => onLayout("stream"),
        "/": onFind,
        l: watch.goLive,
        " ": watch.toggle,
      };
      const act = does[event.key];
      if (!act || (event.key === " " && target?.closest("button, a"))) return;
      event.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

interface WatchedProps {
  sample: LiveExecution;
  read: LiveRead;
  address: string;
  onAgain: () => void;
}

function StreamNote({ read, onAgain }: { read: LiveRead; onAgain: () => void }) {
  if (read.ended) {
    return (
      <p>
        {`${read.ended} `}
        <button type="button" class={GHOST} onClick={onAgain}>
          Watch again
        </button>
      </p>
    );
  }
  return read.note ? <p>{`The last read failed, trying again: ${read.note}`}</p> : null;
}

function Watched({ sample, read, address, onAgain }: WatchedProps) {
  const run = useMemo(() => liveRun(sample), [sample]);
  const watch = useWatch(run, read.cameAt);
  const [layout, setLayout] = useState<Layout>(rememberedLayout);
  const [sift, setSift] = useState(NO_SIFT);
  const [isFull, setFull] = useState(false);
  const [isFlowShown, setFlowShown] = useState(true);
  const [picked, setPicked] = useState<number | null>(null);
  const findBox = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const span = picked === null ? undefined : spanOfStep(run, picked);
  const pick = (each: Span) => setPicked(each.step.id);
  const changeLayout = (next: Layout) => {
    watch.isFresh.current = false;
    rememberLayout(next);
    setLayout(next);
  };
  const changeSift = (next: Sift) => {
    watch.isFresh.current = false;
    setSift(next);
  };
  const close = () => {
    if (picked !== null) setPicked(null);
    else setFull(false);
  };
  const showLine = () => {
    changeSift(NO_SIFT);
    watch.goLive();
    requestAnimationFrame(() => showBrokenLine(run, scroller.current));
  };
  useKeys({ onLayout: changeLayout, onFind: () => findBox.current?.focus(), onClose: close, watch });
  const hasNote = Boolean(read.note || (read.ended && !sample.settled));
  return (
    <div class="aa-lx tw:flex tw:flex-col tw:gap-3.5">
      <NowPanel run={run} watch={watch} onShowLine={showLine} />
      <section class={`${OV_PANEL} tw:[&]:p-0 tw:overflow-hidden`} aria-label="Where it is">
        {isFlowShown ? <LiveFlow run={run} watch={watch} onPick={pick} /> : null}
        <LiveTrack run={run} watch={watch} isFlowShown={isFlowShown} onFold={() => setFlowShown(!isFlowShown)} />
      </section>
      <LogPanel
        run={run}
        watch={watch}
        layout={layout}
        sift={sift}
        isFull={isFull}
        note={hasNote ? <StreamNote read={read} onAgain={onAgain} /> : null}
        serverNow={() => Date.parse(sample.read_at) + performance.now() - read.cameAt}
        findBox={findBox}
        scroller={scroller}
        onLayout={changeLayout}
        onSift={changeSift}
        onFull={() => setFull(!isFull)}
        onPick={pick}
      >
        {span ? <StepDrawer span={span} watch={watch} address={address} onClose={() => setPicked(null)} /> : null}
      </LogPanel>
    </div>
  );
}

/** The Logs tab of the execution `route` names; `onStatus` hears its status whenever it changes. */
export function LiveLogs({ route, onStatus }: { route: Route; onStatus: (status: string) => void }) {
  const [round, setRound] = useState(0);
  const read = useLiveExecution(executionStreamAddress(route), round);
  const status = read.sample?.execution.status;
  useEffect(() => {
    if (status) onStatus(status);
  }, [status]);
  if (read.sample) {
    const address = executionReadAddress(route) ?? "";
    return <Watched sample={read.sample} read={read} address={address} onAgain={() => setRound(round + 1)} />;
  }
  const problem = read.note || read.ended;
  if (problem) return <Trouble>{`Couldn't read ${route.name}: ${problem}`}</Trouble>;
  return <Waiting service="stepfunctions">Reading its history and the logs of what it called…</Waiting>;
}
