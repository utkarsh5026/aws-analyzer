import { Square, X } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import { type Cause, stopTest, type TestSummary } from "../api";
import { CAUSES, mainCause } from "../causes";
import {
  byKind,
  countVerdicts,
  followed,
  formatCost,
  formatSeconds,
  type Item,
  kindLabel,
  markerDoubt,
  stageOf,
  type Test,
  verdictOf,
} from "../test";
import { Board } from "./Board";
import { Causes } from "./Causes";
import { Facts } from "./Facts";
import { Inspector } from "./Inspector";
import { useTest } from "./useTest";
import { VerdictCells } from "./Verdict";

function StopButton({ id }: { id: string }) {
  const [isStopping, setStopping] = useState(false);
  const stop = () => {
    setStopping(true);
    stopTest(id).catch(() => setStopping(false));
  };
  return (
    <button type="button" class="stop" onClick={stop} disabled={isStopping}>
      <Square size={14} fill="currentColor" aria-hidden="true" /> {isStopping ? "Stopping" : "Stop the test"}
    </button>
  );
}

function modelsLine({ service, model, marker }: TestSummary, isRunning: boolean): string {
  const [answers, marks] = isRunning ? ["answers", "marks"] : ["answered", "marked"];
  const who = marker === model ? `${model} ${answers} and ${marks}` : `${model} ${answers}, ${marker} ${marks}`;
  return `Questions about ${service}: ${who}.`;
}

function markerWords(test: Test): string {
  if (!test.marker) return "not tested yet";
  return `${test.marker.got_right} of ${test.marker.given} right`;
}

function Numbers({ test, about, now }: { test: Test; about: TestSummary; now: number }) {
  const atWork = test.items.filter((item) => stageOf(item) === "answering").length;
  const points = test.items.flatMap((item) => item.mark?.points ?? []);
  const stated = points.filter((point) => point.verdict === "stated").length;
  return (
    <dl class="numbers">
      <div>
        <dt>Time</dt>
        <dd>{formatSeconds(now)}</dd>
      </div>
      {test.state === "running" && (
        <div>
          <dt>Agents at work</dt>
          <dd>
            {atWork} of {about.side_by_side}
          </dd>
        </div>
      )}
      <div>
        <dt>Points stated</dt>
        <dd>{points.length ? `${stated} of ${points.length}` : "none yet"}</dd>
      </div>
      <div>
        <dt>Models' cost</dt>
        <dd>{formatCost(test.cost)}</dd>
      </div>
      <div title="Answers known to be right and wrong are given to the marker too, to see whether it can tell">
        <dt>The marker's own test</dt>
        <dd>{markerWords(test)}</dd>
      </div>
    </dl>
  );
}

/** Which questions the board shows: every one, the ones that aren't right, or those of one cause. */
type Shown = "all" | "not-right" | Cause;

function Filters(props: { items: Item[]; shown: Shown; onShown: (shown: Shown) => void }) {
  const { items, shown, onShown } = props;
  const notRight = items.filter(isNotRight).length;
  return (
    <div class="filters">
      <button type="button" aria-pressed={shown === "all"} onClick={() => onShown("all")}>
        All {items.length}
      </button>
      <button
        type="button"
        aria-pressed={shown === "not-right"}
        onClick={() => onShown("not-right")}
        disabled={!notRight}
      >
        Not right {notRight}
      </button>
      {shown !== "all" && shown !== "not-right" && (
        <button type="button" aria-pressed="true" onClick={() => onShown("all")}>
          {CAUSES[shown].label} <X size={13} aria-label="Show every question again" />
        </button>
      )}
      <ul>
        {byKind(items).map(({ kind, right, marked }) => (
          <li key={kind}>
            {kindLabel(kind)}{" "}
            <b>
              {right}/{marked}
            </b>
          </li>
        ))}
      </ul>
    </div>
  );
}

const isNotRight = (item: Item) => item.mark !== null && item.mark.verdict !== "right";

function shownOf(items: Item[], shown: Shown): Item[] {
  if (shown === "all") return items;
  return items.filter((item) => (shown === "not-right" ? isNotRight(item) : mainCause(item) === shown));
}

function ThrownAway({ test }: { test: Test }) {
  const { thrownAway } = test;
  if (!thrownAway.length) return null;
  return (
    <details class="thrown-away">
      <summary>
        {thrownAway.length === 1 ? "1 question" : `${thrownAway.length} questions`} thrown away before asking
      </summary>
      <ul>
        {thrownAway.map(({ text, why }) => (
          <li key={`${text}${why}`}>
            {text} <span class="small">{why}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One test, live while it runs and in full once it has ended. */
export function TestPage({ id }: { id: string }) {
  const { test, about, problem, now } = useTest(id);
  const [picked, setPicked] = useState(0);
  const [shown, setShown] = useState<Shown>("all");
  const inspector = useRef<HTMLDivElement>(null);
  const openAndGo = (number: number) => {
    setPicked(number);
    requestAnimationFrame(() => inspector.current?.scrollIntoView({ block: "start" }));
  };
  if (!about) return problem ? <p class="trouble">{problem}</p> : <p class="pending">Opening the test</p>;

  const { headline, detail } = verdictOf(test);
  const isRunning = test.state === "running";
  const open = test.items.find((item) => item.question.number === picked) ?? followed(test.items);
  const doubt = markerDoubt(test.marker);
  return (
    <div class="test">
      <header class="verdict">
        <div>
          <h1 aria-live="polite">{headline}</h1>
          <p>
            {detail && <span>{detail} </span>}
            <span class="small">{modelsLine(about, isRunning)}</span>
          </p>
        </div>
        {isRunning ? (
          <StopButton id={id} />
        ) : (
          <a class="go" href="#/">
            New test
          </a>
        )}
      </header>
      <VerdictCells
        counts={countVerdicts(test.items)}
        all={isRunning ? test.planned || about.questions : test.items.length}
      />
      <Numbers test={test} about={about} now={now} />
      {problem && <p class="trouble">{problem}</p>}
      {doubt && <p class="trouble">{doubt}</p>}
      <Causes
        items={test.items}
        picked={shown === "all" || shown === "not-right" ? null : shown}
        onPick={(cause) => setShown(cause ?? "all")}
        onOpen={openAndGo}
      />
      {test.items.length > 0 && <Filters items={test.items} shown={shown} onShown={setShown} />}
      <Board
        test={test}
        items={shownOf(test.items, shown)}
        now={now}
        open={open?.question.number ?? 0}
        onOpen={setPicked}
        isFollowing={isRunning && !picked}
      />
      {isRunning && picked > 0 && (
        <button type="button" class="quiet" onClick={() => setPicked(0)}>
          Follow the agent again
        </button>
      )}
      <div ref={inspector}>{open && <Inspector key={open.question.number} item={open} test={test} />}</div>
      <Facts test={test} onOpen={openAndGo} />
      <ThrownAway test={test} />
    </div>
  );
}
