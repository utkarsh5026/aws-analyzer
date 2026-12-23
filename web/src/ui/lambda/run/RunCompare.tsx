/**
 * Why this run and not the others: what the runs like it share that the good ones don't, as a pair of bars per field,
 * or this run beside the nearest one that worked, field by field.
 */

import { useState } from "preact/hooks";
import type { FieldShare, RunComparison, RunPage, RunsAround } from "../../../api/run";
import { isFailed, runPage, sameInputWords, shareLabel, shortRun } from "../../../lib/runPage";
import { OV_PANEL, OV_PANEL_HEAD, QUIET, SEG } from "../../look";
import { clock } from "../../RunsTab";

type View = "all" | "nearest";

const ROW = [
  "aa-run-field tw:grid tw:grid-cols-[minmax(180px,1fr)_minmax(0,1.3fr)_44px_minmax(0,1.3fr)_44px] tw:gap-2.5",
  "tw:items-center tw:py-1.5 tw:border-t tw:border-line tw:text-[.84rem] tw:text-muted tw:[&.aa-differs]:text-ink",
].join(" ");
const BAR = "tw:block tw:h-2 tw:rounded-[4px] tw:bg-paper-2 tw:overflow-hidden";
const FILL = "tw:block tw:h-full tw:rounded-[4px]";
const TABLE = [
  "aa-run-beside tw:w-full tw:border-collapse tw:text-[.84rem] tw:[&_th]:text-left tw:[&_th]:font-medium",
  "tw:[&_th]:text-muted tw:[&_:is(th,td)]:py-1.5 tw:[&_:is(th,td)]:px-2.5 tw:[&_td]:border-t tw:[&_td]:border-line",
  "tw:[&_td]:[overflow-wrap:anywhere] tw:[&_tr.aa-differs_td]:bg-warn-soft",
].join(" ");

function Bar({ share, colour }: { share: number; colour: string }) {
  return (
    <span class={BAR}>
      <span class={FILL} style={{ width: `${100 * share}%`, background: colour }} />
    </span>
  );
}

function FieldRow({ field }: { field: FieldShare }) {
  return (
    <li class={field.differs ? `${ROW} aa-differs` : ROW}>
      <code class="tw:font-mono tw:text-[.8rem] tw:[overflow-wrap:anywhere]">{field.test}</code>
      <Bar share={field.like} colour={field.differs ? "var(--bad)" : "var(--line-2)"} />
      <span>{shareLabel(field.like)}</span>
      <Bar share={field.good} colour={field.differs ? "var(--ok)" : "var(--line-2)"} />
      <span>{shareLabel(field.good)}</span>
    </li>
  );
}

function AllRuns({ comparison }: { comparison: RunComparison }) {
  if (!comparison.fields.length) return null;
  return (
    <ul class="tw:m-0 tw:mt-2.5 tw:p-0 tw:list-none">
      <li class={`${ROW} tw:border-t-0 tw:text-[.76rem]`}>
        <span />
        <span class="tw:col-span-2">{`${comparison.like} that ${comparison.like_words}`}</span>
        <span class="tw:col-span-2">{`${comparison.good} that worked`}</span>
      </li>
      {comparison.fields.map((field) => (
        <FieldRow key={field.name} field={field} />
      ))}
    </ul>
  );
}

function Nearest({ page, comparison }: { page: RunPage; comparison: RunComparison }) {
  const near = comparison.nearest;
  if (!near) return <p class={QUIET}>No other run worked in this window.</p>;
  return (
    <table class={TABLE}>
      <thead>
        <tr>
          <th scope="col">Field</th>
          <th scope="col">{`This run, ${clock(page.run.start)}`}</th>
          <th scope="col">
            <a href={runPage(page.function, near.request_id, near.start)}>
              {`${shortRun(near.request_id)}, ${clock(near.start)}`}
            </a>
          </th>
        </tr>
      </thead>
      <tbody>
        {near.fields.map((field) => (
          <tr key={field.name} class={field.differs ? "aa-differs" : ""}>
            <td>{field.name}</td>
            <td>{field.here || "—"}</td>
            <td>{field.there || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Switch({ view, onView }: { view: View; onView: (view: View) => void }) {
  const choices: [View, string][] = [
    ["all", "All runs"],
    ["nearest", "Nearest good run"],
  ];
  return (
    <span class={SEG}>
      {choices.map(([key, label]) => (
        <button
          key={key}
          type="button"
          class={view === key ? "aa-on" : ""}
          aria-pressed={view === key}
          onClick={() => onView(key)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}

export function RunCompare({ page, around }: { page: RunPage; around: RunsAround }) {
  const { comparison } = around;
  const [view, setView] = useState<View>(comparison.fields.some((field) => field.differs) ? "all" : "nearest");
  const same = comparison.same_input;
  return (
    <section class={`${OV_PANEL} aa-run-compare`} aria-label="Why this run and not the others">
      <div class={OV_PANEL_HEAD}>
        <h2>{isFailed(page.run) ? "Why this run and not the others?" : "Against the other runs"}</h2>
        <Switch view={view} onView={setView} />
      </div>
      <p class="tw:mt-0 tw:mb-2 tw:text-[.88rem] tw:text-muted">
        <strong class="tw:text-ink tw:font-semibold">{`${comparison.headline}. `}</strong>
        {comparison.detail}
      </p>
      {view === "all" ? <AllRuns comparison={comparison} /> : <Nearest page={page} comparison={comparison} />}
      {same ? <p class={`${QUIET} tw:mt-2.5 tw:mb-0`}>{sameInputWords(same, isFailed(page.run))}</p> : null}
      <p class={`${QUIET} tw:mt-2.5 tw:mb-0 tw:text-[.78rem]`}>
        {`From ${around.runs.toLocaleString("en-US")} runs, ${clock(around.since)} to ${clock(around.until)}${
          around.truncated ? " (only the newest lines of that time were read)" : ""
        }. Fields are what the function logs and what Lambda says of each run.`}
      </p>
    </section>
  );
}
