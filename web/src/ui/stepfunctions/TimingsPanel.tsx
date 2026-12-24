/**
 * Where time goes, state by state, under the Overview's graph when it's coloured by it: each state's runs in the
 * newest succeeded executions, its median and longest run, its share of their time and its tries, then what those
 * numbers say to change. A click on a state picks it on the graph.
 */

import type { PageMarks, PageTiming } from "../../api/stepfunctions";
import { secondsWords, shareWords } from "../../lib/machinePage";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { Fixes } from "../overview/Parts";
import type { FixPlace } from "./ExecutionInspector";
import { SFN_TABLE, STATE_NAME } from "./ExecutionParts";

const INDENT_PX = 14;
const PERCENT = 100;
const NUMBER = "tw:[font-variant-numeric:tabular-nums] tw:whitespace-nowrap";
const BAR =
  "tw:block tw:h-1.5 tw:rounded-full tw:bg-accent tw:origin-left tw:motion-safe:[animation:aa-grow-right_.5s_both]";

function triesWords(timing: PageTiming): string {
  if (timing.tries === null) return "—";
  return timing.tries === 1 ? "1" : `${timing.tries.toFixed(1)} a run`;
}

function Share({ share }: { share: number | null }) {
  if (share === null) return <span class="tw:text-muted">in the state round it</span>;
  return (
    <span class="tw:grid tw:grid-cols-[4.5ch_minmax(0,1fr)] tw:items-center tw:gap-2">
      {shareWords(share)}
      <i class={BAR} style={{ width: `${Math.max(1, share * PERCENT)}%` }} />
    </span>
  );
}

interface TimingsProps {
  marks: PageMarks;
  picked: string;
  onPick: (name: string) => void;
  fixPlace: FixPlace;
}

/** The table and its findings; nothing when no execution succeeded to time. */
export function TimingsPanel({ marks, picked, onPick, fixPlace }: TimingsProps) {
  if (!marks.timings.length) return null;
  return (
    <section class={`${OV_PANEL} aa-sfn-timings ${OV_ENTER}`} aria-label="Where time goes, state by state">
      <div class={OV_PANEL_HEAD}>
        <h2>Where time goes, state by state</h2>
        <span>{`the newest ${marks.read} that succeeded · click a state to find it on the graph`}</span>
      </div>
      <table class={SFN_TABLE}>
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Runs</th>
            <th scope="col">Median</th>
            <th scope="col">Longest</th>
            <th scope="col" class="tw:w-[34%]">
              Share of the time
            </th>
            <th scope="col">Tries</th>
          </tr>
        </thead>
        <tbody>
          {marks.timings.map((timing) => (
            <tr key={timing.name} class={timing.name === picked ? "aa-on" : ""}>
              <th scope="row" style={{ paddingLeft: `${10 + timing.depth * INDENT_PX}px` }}>
                <button type="button" class={STATE_NAME} onClick={() => onPick(timing.name)}>
                  {timing.name}
                </button>
              </th>
              <td class={NUMBER}>{timing.runs.toLocaleString("en-US")}</td>
              <td class={NUMBER}>{secondsWords(timing.median)}</td>
              <td class={NUMBER}>{secondsWords(timing.longest)}</td>
              <td class={NUMBER}>
                <Share share={timing.share} />
              </td>
              <td class={`${NUMBER} ${(timing.tries ?? 1) > 1 ? "tw:text-warn" : ""}`} title={timing.retry_error}>
                {triesWords(timing)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {marks.findings.length ? (
        <div class="tw:mt-4">
          <Fixes findings={marks.findings} passing={[]} empty="" {...fixPlace} />
        </div>
      ) : null}
    </section>
  );
}
