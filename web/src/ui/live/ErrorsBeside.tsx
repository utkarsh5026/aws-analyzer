/**
 * What's failing while Live runs, beside the list: the last minutes as bars, and each error under whether it's new,
 * still coming or quiet, with a dot for each time it came. A click keeps the list to that error.
 */

import type { LiveBoard, LiveProblem, ProblemState } from "../../lib/liveBoard";
import { BARS, laneDots, lengthWords, placeWords, problemWords } from "../../lib/liveBoard";
import { OV_PANEL, QUIET } from "../look";

const PANEL = `${OV_PANEL} aa-lv-errors tw:sticky tw:top-[calc(var(--bar)+62px)] tw:max-h-[calc(100vh-var(--bar)-80px)] tw:overflow-auto`;
const PROBLEM = [
  "aa-lv-problem tw:block tw:w-[calc(100%+16px)] tw:-mx-2 tw:py-1.5 tw:px-2 tw:border-0 tw:rounded-md tw:text-left",
  "tw:[background:none] tw:[font:inherit] tw:text-ink tw:cursor-pointer tw:hover:bg-paper tw:[&.aa-on]:bg-accent-soft",
  "tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const WORDS = "tw:block tw:font-mono tw:text-[.79rem] tw:leading-[1.45] tw:[overflow-wrap:anywhere] tw:line-clamp-3";
const HEADINGS: Record<ProblemState, string> = {
  new: "New since Live began",
  coming: "Still happening",
  quiet: "Quiet for 3 minutes",
};
const STATES: ProblemState[] = ["new", "coming", "quiet"];
const PULSE_HEIGHT = 46;
const BAR_WIDTH = 0.72;
const LEAST_ERROR_HEIGHT = 4;

function Pulse({ board, began, noun }: { board: LiveBoard; began: number; noun: string }) {
  const beganAt = ((began - board.start) / (board.end - board.start)) * BARS;
  const said = `${board.count.toLocaleString("en-US")} ${noun}s, ${board.errors.toLocaleString("en-US")} with errors, in the last ${lengthWords(board.end - board.start)}`;
  return (
    <>
      <svg
        class="aa-lv-pulse tw:block tw:w-full tw:h-[46px]"
        viewBox={`0 0 ${BARS} ${PULSE_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={said}
      >
        {board.bars.map((bar, place) => {
          const height = (bar.count / board.most) * PULSE_HEIGHT;
          const bad = bar.errors ? Math.max(LEAST_ERROR_HEIGHT, (bar.errors / board.most) * PULSE_HEIGHT) : 0;
          return (
            <g key={place} opacity={place + 1 <= beganAt ? 0.5 : 1}>
              <rect
                class="tw:[fill:color-mix(in_srgb,var(--accent)_48%,var(--surface))]"
                x={place}
                width={BAR_WIDTH}
                y={PULSE_HEIGHT - height}
                height={height}
              />
              <rect class="tw:fill-bad" x={place} width={BAR_WIDTH} y={PULSE_HEIGHT - bad} height={bad} />
            </g>
          );
        })}
        {beganAt > 0 ? (
          <line
            class="tw:stroke-ok tw:[stroke-dasharray:3_3]"
            x1={beganAt}
            x2={beganAt}
            y1={0}
            y2={PULSE_HEIGHT}
            vector-effect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      <p class="tw:flex tw:justify-between tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.74rem]">
        <span>{`${lengthWords(board.end - board.start)} ago`}</span>
        {beganAt > 0 ? <span class="tw:text-ok">dashed: Live began</span> : null}
        <span>now</span>
      </p>
    </>
  );
}

function Lane({ problem, board }: { problem: LiveProblem; board: LiveBoard }) {
  return (
    <span class="tw:relative tw:block tw:h-3.5 tw:mt-1" aria-hidden="true">
      <span class="tw:absolute tw:inset-x-0 tw:top-1/2 tw:h-px tw:bg-line" />
      {laneDots(problem.times, board.start, board.end).map((place) => (
        <span
          key={place}
          class={`tw:absolute tw:top-1/2 tw:w-[7px] tw:h-[7px] tw:-mt-[3px] tw:-ml-[3px] tw:rounded-full tw:bg-bad ${problem.state === "quiet" ? "tw:opacity-45" : "tw:opacity-80"}`}
          style={{ left: `${place}%` }}
        />
      ))}
    </span>
  );
}

function seenWords(problem: LiveProblem, now: number): string {
  const seen =
    problem.state === "new"
      ? `began ${lengthWords(now - problem.first)} ago`
      : `last ${lengthWords(now - problem.last)} ago`;
  return [placeWords(problem.places), seen].filter(Boolean).join(" · ");
}

interface ErrorsBesideProps {
  board: LiveBoard;
  /** When Live began, by the server's clock. */
  began: number;
  /** What the list holds, one of them: 'line'. */
  noun: string;
  /** What an error is compared with to be called new. */
  knownWords: string;
  picked: string;
  onPick: (shape: string) => void;
}

export function ErrorsBeside({ board, began, noun, knownWords, picked, onPick }: ErrorsBesideProps) {
  return (
    <section class={PANEL} aria-label="What's failing">
      <Pulse board={board} began={began} noun={noun} />
      {board.problems.length ? null : <p class={`${QUIET} tw:mt-3 tw:mb-0`}>{`No ${noun} reports an error.`}</p>}
      {STATES.map((state) => {
        const problems = board.problems.filter((problem) => problem.state === state);
        if (!problems.length) return null;
        return (
          <div key={state} class="tw:mt-3">
            <h3 class="tw:m-0 tw:mb-0.5 tw:text-[.76rem] tw:font-semibold tw:text-muted">{HEADINGS[state]}</h3>
            {problems.map((problem) => (
              <button
                key={problem.shape}
                type="button"
                class={`${PROBLEM}${picked === problem.shape ? " aa-on" : ""}`}
                aria-pressed={picked === problem.shape}
                title={problem.headline}
                onClick={() => onPick(picked === problem.shape ? "" : problem.shape)}
              >
                <span class={WORDS}>{problemWords(problem)}</span>
                <span class="tw:flex tw:gap-2 tw:mt-0.5 tw:text-muted tw:text-[.77rem]">
                  <strong class="tw:text-bad">{`${problem.times.length.toLocaleString("en-US")}×`}</strong>
                  <span>{seenWords(problem, board.end)}</span>
                </span>
                <Lane problem={problem} board={board} />
              </button>
            ))}
          </div>
        );
      })}
      <p class="tw:mt-3 tw:mb-0 tw:text-muted tw:text-[.74rem]">{knownWords}</p>
    </section>
  );
}
