import { useEffect, useRef } from "preact/hooks";
import { CAUSES, mainCause } from "../causes";
import { placed, type Scale, scaleFor, tickLabel } from "../scale";
import { formatSeconds, type Item, kindLabel, type Step, stageOf, type Test } from "../test";
import { Stamp } from "./Verdict";

function CallBar({ step, scale, now }: { step: Step; scale: Scale; now: number }) {
  if (!step.call) return null;
  const state = step.to === null ? "running" : step.call.state;
  return <i class={`bar-call is-${state}`} style={placed(scale, step.from, step.to ?? now)} title={step.call.words} />;
}

/** A question's time so far: waiting, answering with its tool calls inside, then being marked. */
function Track({ item, scale, now }: { item: Item; scale: Scale; now: number }) {
  const { writtenAt, askedAt, answeredAt, markedAt } = item;
  return (
    <span class="track">
      <i class="bar-wait" style={placed(scale, writtenAt, askedAt ?? now)} />
      {askedAt !== null && <i class="bar-answer" style={placed(scale, askedAt, answeredAt ?? now)} />}
      {item.steps.map((step) => (
        <CallBar key={step.key} step={step} scale={scale} now={now} />
      ))}
      {answeredAt !== null && <i class="bar-mark" style={placed(scale, answeredAt, markedAt ?? now)} />}
    </span>
  );
}

function Outcome({ item, now }: { item: Item; now: number }) {
  if (item.mark) return <Stamp verdict={item.mark.verdict} />;
  const stage = stageOf(item);
  if (stage === "waiting") return <span class="outcome">Waiting</span>;
  if (stage === "marking") return <span class="outcome is-marking">Being marked</span>;
  return <span class="outcome is-answering">{formatSeconds(now - (item.askedAt ?? now))}</span>;
}

/** What the row says under its question: what the agent does this moment, else its kind and, when it isn't right, why. */
function rowNote(item: Item): string {
  const last = item.steps.at(-1);
  if (stageOf(item) === "answering" && last) return last.call?.words ?? last.text;
  const cause = mainCause(item);
  const why = cause ? CAUSES[cause].label : "";
  return [why, kindLabel(item.question.kind), item.question.about].filter(Boolean).join(" · ");
}

interface RowProps {
  item: Item;
  scale: Scale;
  now: number;
  isOpen: boolean;
  onOpen: (number: number) => void;
}

function Row({ item, scale, now, isOpen, onOpen }: RowProps) {
  const { number, text } = item.question;
  return (
    <button
      type="button"
      class={`row stage-${stageOf(item)}${mainCause(item) ? " is-off" : ""}`}
      aria-current={isOpen || undefined}
      onClick={() => onOpen(number)}
    >
      <span class="row-number">{number}</span>
      <span class="row-words">
        <span class="row-question" title={text}>
          {text}
        </span>
        <span class="row-note">{rowNote(item)}</span>
      </span>
      <Track item={item} scale={scale} now={now} />
      <span class="row-end">
        <Outcome item={item} now={now} />
      </span>
    </button>
  );
}

/** The lab's own row: reading the account, then writing the questions. */
function LabRow({ test, scale, now }: { test: Test; scale: Scale; now: number }) {
  const isShort = test.items.length < test.planned;
  const isWriting = test.state === "running" && isShort;
  const lastWritten = Math.max(test.sheetAt ?? 0, ...test.items.map((item) => item.writtenAt));
  const written = isShort ? now : lastWritten;
  const facts = test.sheet?.facts.length;
  return (
    <div class="row row-lab">
      <span class="row-number" />
      <span class="row-words">
        <span class="row-question">The lab</span>
        <span class="row-note">
          {facts ? `${facts} facts read, ${test.items.length} of ${test.planned} questions written` : test.reading}
        </span>
      </span>
      <span class="track">
        <i class="bar-read" style={placed(scale, 0, test.sheetAt ?? now)} title="Reading the account" />
        {test.sheetAt !== null && (
          <i class="bar-write" style={placed(scale, test.sheetAt, written)} title="Writing the questions" />
        )}
      </span>
      <span class="row-end">
        <span class="outcome">{test.sheet ? (isWriting ? "Writing" : "") : "Reading"}</span>
      </span>
    </div>
  );
}

function Axis({ scale, now, isRunning }: { scale: Scale; now: number; isRunning: boolean }) {
  return (
    <div class="axis" aria-hidden="true">
      {scale.ticks.map((tick) => (
        <span key={tick} style={{ left: placed(scale, tick, tick).left }}>
          {tickLabel(tick)}
        </span>
      ))}
      {isRunning && <b style={{ left: placed(scale, now, now).left }} />}
    </div>
  );
}

interface BoardProps {
  test: Test;
  items: Item[];
  now: number;
  open: number;
  onOpen: (number: number) => void;
  /** Whether the list scrolls along to the open question. */
  isFollowing: boolean;
}

/** Every question against one clock. */
export function Board({ test, items, now, open, onOpen, isFollowing }: BoardProps) {
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = rows.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]");
    if (isFollowing && open && box && row) box.scrollTop = row.offsetTop - box.offsetTop - box.clientHeight / 3;
  }, [open, isFollowing]);
  const isRunning = test.state === "running";
  const scale = scaleFor(now, isRunning);
  return (
    <section class="board" aria-label="Every question, by the time it took">
      <Axis scale={scale} now={now} isRunning={isRunning} />
      <LabRow test={test} scale={scale} now={now} />
      <div class="board-rows" ref={rows}>
        {items.map((item) => (
          <Row
            key={item.question.number}
            item={item}
            scale={scale}
            now={now}
            isOpen={item.question.number === open}
            onOpen={onOpen}
          />
        ))}
      </div>
      <ul class="legend">
        <li class="key-wait">Waiting for an agent</li>
        <li class="key-answer">Thinking</li>
        <li class="key-call">Reading AWS</li>
        <li class="key-mark">Being marked</li>
      </ul>
    </section>
  );
}
