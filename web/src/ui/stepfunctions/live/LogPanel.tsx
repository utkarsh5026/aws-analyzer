/**
 * The logs themselves: Side by side or One stream, a search over every step's lines, Problems for errors and warnings
 * alone, and Full screen. It takes the height the window has left, and stays at the newest line until it's scrolled
 * back; then a button says how many lines came meanwhile.
 */

import { useSignal } from "@preact/signals";
import { ArrowDown, Columns3, Maximize, Minimize, Rows3 } from "lucide-preact";
import type { ComponentChildren, RefObject } from "preact";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { countBy, isSifting, type LiveRun, type Sift, type Span, troubles } from "../../../lib/liveRun";
import { freshWords, gapWords } from "../../../lib/liveWords";
import { Icon } from "../../Icon";
import { CHIP, GHOST, SEG } from "../../look";
import { OneStream } from "./OneStream";
import { SideBySide } from "./SideBySide";
import type { Watch } from "./useWatch";

export type Layout = "side" | "stream";

const AT_END_PX = 6;

const PANEL = [
  "aa-lx-log tw:relative tw:flex tw:flex-col tw:overflow-hidden tw:rounded-xl tw:border tw:border-line tw:bg-surface",
  "tw:h-[max(340px,calc(100vh_-_var(--from,520px)_-_14px))]",
  "tw:[&.aa-full]:fixed tw:[&.aa-full]:inset-2.5 tw:[&.aa-full]:z-60 tw:[&.aa-full]:h-auto",
  "tw:[&.aa-full]:[box-shadow:0_20px_70px_rgba(43,38,34,.35)]",
].join(" ");
const FIND = [
  "aa-lx-find tw:flex tw:flex-[0_1_300px] tw:items-center tw:pr-2 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-surface tw:focus-within:border-accent",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-1 tw:[&_input]:px-2.5 tw:[&_input]:border-0",
  "tw:[&_input]:bg-transparent tw:[&_input]:text-ink tw:[&_input]:font-sans tw:[&_input]:text-[.82rem]",
  "tw:[&_input]:[outline:none] tw:[&_input:focus]:[box-shadow:none] tw:[&_input:focus]:[outline:none]",
].join(" ");
const NEWER = [
  "aa-lx-newer tw:absolute tw:bottom-3.5 tw:left-1/2 tw:[translate:-50%_0] tw:py-1.5 tw:px-4 tw:border-0",
  "tw:rounded-full tw:bg-accent tw:text-page tw:text-[.82rem] tw:font-semibold tw:cursor-pointer tw:z-4",
  "tw:[box-shadow:0_6px_20px_rgba(43,38,34,.25)]",
].join(" ");

export interface LogPanelProps {
  run: LiveRun;
  watch: Watch;
  layout: Layout;
  sift: Sift;
  isFull: boolean;
  note: ComponentChildren;
  /** The server's clock now, in milliseconds. */
  serverNow: () => number;
  findBox: RefObject<HTMLInputElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  onLayout: (layout: Layout) => void;
  onSift: (sift: Sift) => void;
  onFull: () => void;
  onPick: (span: Span) => void;
  children: ComponentChildren;
}

function Problems({ run, watch, sift, onSift }: Pick<LogPanelProps, "run" | "watch" | "sift" | "onSift">) {
  const all = useMemo(() => troubles(run), [run]);
  const count = countBy(all, watch.view.value);
  return (
    <button
      type="button"
      class={`${CHIP} tw:[&]:py-0.5 tw:[&]:text-[.8rem] ${sift.onlyProblems ? "aa-on" : ""}`}
      aria-pressed={sift.onlyProblems}
      onClick={() => onSift({ ...sift, onlyProblems: !sift.onlyProblems })}
    >
      Problems
      <b class={count && !sift.onlyProblems ? "tw:text-bad" : ""}>{count}</b>
    </button>
  );
}

function Fresh({ run, watch, serverNow }: Pick<LogPanelProps, "run" | "watch" | "serverNow">) {
  void watch.live.value;
  return (
    <span
      class="aa-lx-fresh tw:ml-auto tw:text-[.76rem] tw:text-muted tw:whitespace-nowrap"
      title="Step Functions' history is read every 2 seconds and the logs every 4. CloudWatch Logs hands lines over a few seconds after they're written."
    >
      {freshWords(run.sample, serverNow())}
    </span>
  );
}

function Tools(props: LogPanelProps) {
  const { run, watch, layout, sift, isFull, findBox, onLayout, onSift, onFull, serverNow } = props;
  return (
    <div class="aa-lx-tools tw:flex tw:flex-wrap tw:items-center tw:gap-2.5 tw:py-2.5 tw:px-3.5 tw:border-b tw:border-line">
      <fieldset class={SEG} aria-label="How the logs are laid out">
        <button
          type="button"
          class={layout === "side" ? "aa-on" : ""}
          aria-pressed={layout === "side"}
          title="A lane per branch or item, on one clock (1)"
          onClick={() => onLayout("side")}
        >
          <Icon of={Columns3} size={13} />
          Side by side
        </button>
        <button
          type="button"
          class={layout === "stream" ? "aa-on" : ""}
          aria-pressed={layout === "stream"}
          title="Every line in time order (2)"
          onClick={() => onLayout("stream")}
        >
          <Icon of={Rows3} size={13} />
          One stream
        </button>
      </fieldset>
      <label class={FIND}>
        <input
          ref={findBox}
          type="search"
          placeholder="Find in every step's lines"
          aria-label="Find in every step's lines"
          autocomplete="off"
          value={sift.words}
          onInput={(event) => onSift({ ...sift, words: event.currentTarget.value.trimStart() })}
        />
        <kbd>/</kbd>
      </label>
      <Problems run={run} watch={watch} sift={sift} onSift={onSift} />
      <Fresh run={run} watch={watch} serverNow={serverNow} />
      <button type="button" class={GHOST} aria-pressed={isFull} onClick={onFull}>
        <Icon of={isFull ? Minimize : Maximize} size={13} />
        {isFull ? "Exit" : "Full screen"}
      </button>
    </div>
  );
}

function linesShown(run: LiveRun): { at: number }[] {
  const lines = run.sections.flatMap((section) =>
    section.spans.filter((span) => span.lane !== null).flatMap((span) => span.lines),
  );
  return lines.map((line) => ({ at: line.at })).sort((a, b) => a.at - b.at);
}

/** Keeps the scrolled box at its end as it grows, until the reader scrolls back; `behind` counts what came since. */
function useStickToEnd(props: LogPanelProps) {
  const { run, watch, scroller } = props;
  const content = useRef<HTMLDivElement>(null);
  const isStuck = useSignal(true);
  const seenWhen = useSignal(0);
  const lines = useMemo(() => linesShown(run), [run]);
  const toEnd = () => {
    isStuck.value = true;
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  };
  useLayoutEffect(() => {
    const box = scroller.current;
    const inside = content.current;
    if (!box || !inside) return;
    const watcher = new ResizeObserver(() => {
      if (isStuck.peek()) box.scrollTop = box.scrollHeight;
    });
    watcher.observe(inside);
    watcher.observe(box);
    let from = box.scrollTop;
    const onScroll = () => {
      const isAtEnd = box.scrollHeight - box.scrollTop - box.clientHeight < AT_END_PX;
      if (isAtEnd) isStuck.value = true;
      else if (box.scrollTop < from - 1 && isStuck.peek()) {
        isStuck.value = false;
        seenWhen.value = watch.view.peek();
      }
      from = box.scrollTop;
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      watcher.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, []);
  return { content, isStuck, seenWhen, lines, toEnd };
}

function Newer({ stick, watch }: { stick: ReturnType<typeof useStickToEnd>; watch: Watch }) {
  if (stick.isStuck.value) return null;
  const newer = countBy(stick.lines, watch.view.value) - countBy(stick.lines, stick.seenWhen.value);
  if (newer <= 0) return null;
  return (
    <button type="button" class={NEWER} onClick={stick.toEnd}>
      <Icon of={ArrowDown} size={13} />
      {`${newer.toLocaleString("en-US")} new ${newer === 1 ? "line" : "lines"}`}
    </button>
  );
}

function NothingFound({ run, watch, sift }: Pick<LogPanelProps, "run" | "watch" | "sift">) {
  const hasAny = useMemo(() => {
    if (!isSifting(sift)) return true;
    const words = sift.words.toLowerCase();
    return run.sections.some((section) =>
      section.spans.some((span) => span.lane !== null && span.lines.some((line) => matches(span, line.text, words))),
    );
  }, [run, sift]);
  void watch.view.value;
  if (hasAny) return null;
  return <p class="tw:m-0 tw:p-6 tw:text-muted tw:text-[.86rem]">{`No line says "${sift.words}" so far.`}</p>;
}

function matches(span: Span, text: string, words: string): boolean {
  return `${span.title} ${span.step.name} ${span.step.function} ${text}`.toLowerCase().includes(words);
}

/** Where the panel starts on the page, so it can take the rest of the window. */
function useRestOfWindow(panel: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = panel.current;
    const before = element?.parentElement;
    if (!element || !before) return;
    const measure = () => {
      if (element.classList.contains("aa-full")) return;
      const from = element.getBoundingClientRect().top + window.scrollY;
      element.style.setProperty("--from", `${Math.round(from)}px`);
    };
    measure();
    const watcher = new ResizeObserver(measure);
    for (const child of before.children) if (child !== element) watcher.observe(child);
    window.addEventListener("resize", measure);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
}

export function LogPanel(props: LogPanelProps) {
  const { run, watch, layout, sift, isFull, scroller, note, onPick, children } = props;
  const panel = useRef<HTMLElement>(null);
  const stick = useStickToEnd(props);
  useRestOfWindow(panel);
  useLayoutEffect(() => {
    const later = requestAnimationFrame(() => {
      watch.isFresh.current = true;
    });
    return () => cancelAnimationFrame(later);
  });
  const Body = layout === "side" ? SideBySide : OneStream;
  const gaps = gapWords(run.sample);
  return (
    <section ref={panel} class={`${PANEL} ${isFull ? "aa-full" : ""}`} aria-label="Logs">
      <Tools {...props} />
      {note || gaps.length ? (
        <div class="aa-lx-gaps tw:py-1.5 tw:px-3.5 tw:border-b tw:border-line tw:bg-warn-soft tw:text-[.8rem] tw:[&_p]:m-0">
          {note}
          {gaps.map((gap) => (
            <p key={gap}>{gap}</p>
          ))}
        </div>
      ) : null}
      <section
        ref={scroller}
        class="aa-lx-scroll tw:flex-1 tw:overflow-auto tw:bg-paper tw:[overflow-anchor:none] tw:focus-visible:-outline-offset-2"
        aria-label="The log lines"
      >
        <div ref={stick.content} class="tw:pb-8">
          <Body sections={run.sections} watch={watch} sift={sift} onPick={onPick} />
          <NothingFound run={run} watch={watch} sift={sift} />
        </div>
      </section>
      <Newer stick={stick} watch={watch} />
      {children}
    </section>
  );
}
