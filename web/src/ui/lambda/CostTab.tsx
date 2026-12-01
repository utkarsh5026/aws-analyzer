/**
 * The Cost tab of a Lambda function's page: what it costs a month by part, each part's sum written out so the
 * estimate isn't taken on trust (the function's page, GET /api/lambda_functions/functions/<name>, read once with the
 * Overview), then a memory what-if worked out in the browser from its runs (the Performance tab's read, kept, so
 * switching tabs reads nothing again): a slider over the sizes Lambda allows, what each would cost a month, how long
 * runs might take (from as fast as now, for code that waits on the network, to slower in proportion to the CPU taken
 * away, for code that computes), whether the runs fit in it, and the command that sets it. The size picked is in the
 * address (memory=).
 */

import { useState } from "preact/hooks";
import type { FunctionPage } from "../../api/function";
import type { PerformancePage } from "../../api/performance";
import { CopyButton } from "../../blocks/actions";
import { costParts, monthlyTotal } from "../../lib/overview";
import { COST_TAB, functionPage, LAMBDA, PERFORMANCE_TAB } from "../../lib/pages";
import {
  changeWords,
  dollars,
  memoryChoices,
  memoryWhatIf,
  runTime,
  startingMemory,
  type WhatIf,
} from "../../lib/performance";
import { useRead } from "../useRead";
import { performanceAddress, performanceWindow } from "./PerformanceTab";

const PERCENT = 100;
const FIT_WORDS: Record<string, string> = {
  killed: "Too small: a run used more than this, and Lambda kills a run that runs out of memory.",
  tight: "Tight: less than 30% room above the most a run used.",
  fits: "Room to spare above the most a run used.",
};

function Workings({ page }: { page: FunctionPage }) {
  const total = monthlyTotal(page);
  const parts = costParts(page);
  if (total === null) return <p class="aa-b-note">No cost could be worked out: CloudWatch's numbers weren't read.</p>;
  return (
    <section aria-label="What it costs a month">
      <h2 class="aa-ov-h">{`What it costs a month: about ${dollars(total)}`}</h2>
      <div class="aa-ov-split" aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.key} class={`aa-ov-part aa-ov-part-${index}`} style={{ flexGrow: part.share }} />
        ))}
      </div>
      <table class="aa-cost-table">
        <thead>
          <tr>
            <th scope="col">Part</th>
            <th scope="col">Measured, a month</th>
            <th scope="col">Price</th>
            <th scope="col">Sum</th>
            <th scope="col">Cost</th>
          </tr>
        </thead>
        <tbody>
          {page.cost_workings.map((working) => (
            <tr key={working.part}>
              <th scope="row">{working.part.replaceAll("_", " ")}</th>
              <td>{working.measured}</td>
              <td>{working.price}</td>
              <td>
                <code>{working.sum}</code>
              </td>
              <td class="aa-cost-num">{dollars(working.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="aa-quiet">{`An estimate at ${page.prices}, from CloudWatch's last ${page.days} days, before the free tier (1M requests and 400,000 GB-seconds a month for the whole account).`}</p>
    </section>
  );
}

function Slider({
  choices,
  memory,
  current,
  onPick,
}: {
  choices: number[];
  memory: number;
  current: number;
  onPick: (memory: number) => void;
}) {
  const index = Math.max(0, choices.indexOf(memory));
  return (
    <div class="aa-cost-slider">
      <label for="aa-cost-memory">Memory</label>
      <input
        id="aa-cost-memory"
        type="range"
        min={0}
        max={choices.length - 1}
        step={1}
        value={index}
        aria-valuetext={`${memory} MB`}
        onInput={(event) => onPick(choices[Number(event.currentTarget.value)] ?? memory)}
      />
      <output for="aa-cost-memory">{`${memory.toLocaleString("en-US")} MB`}</output>
      <span class="aa-quiet">
        {memory === current ? "what it has now" : `now ${current.toLocaleString("en-US")} MB`}
      </span>
    </div>
  );
}

function costRange(whatIf: WhatIf): string {
  const low = Math.min(whatIf.computeSameSpeed, whatIf.computeSlower);
  const high = Math.max(whatIf.computeSameSpeed, whatIf.computeSlower);
  return Math.abs(high - low) < 0.005 ? dollars(low) : `${dollars(low)} to ${dollars(high)}`;
}

function runRange(ms: number | null, slowdown: number): string {
  if (ms === null) return "—";
  return slowdown > 1.01 ? `${runTime(ms)} to ${runTime(ms * slowdown)}` : runTime(ms);
}

function Outcome({ whatIf, current }: { whatIf: WhatIf; current: number }) {
  const isSame = whatIf.memoryMb === current;
  const fitTone = whatIf.fit === "killed" ? "bad" : whatIf.fit === "tight" ? "warn" : "ok";
  const change = changeWords(whatIf.computeSameSpeed, whatIf.computeNow);
  return (
    <div class="aa-cost-outcome">
      <dl class="aa-ov-cards">
        <div class="aa-ov-card">
          <dt>Compute a month</dt>
          <dd>{costRange(whatIf)}</dd>
          <span class="aa-quiet">
            {isSame ? "what it costs now" : `now ${dollars(whatIf.computeNow)} (${change} if as fast)`}
          </span>
        </div>
        <div class="aa-ov-card">
          <dt>Typical run</dt>
          <dd>{runRange(whatIf.typicalMs, whatIf.slowdown)}</dd>
        </div>
        <div class={`aa-ov-card${whatIf.nearTimeout ? " aa-tone-warn" : ""}`}>
          <dt>1 in 100 takes, up to</dt>
          <dd>{runTime(whatIf.slowestMs)}</dd>
          {whatIf.nearTimeout ? <span>close to the timeout if it computes</span> : null}
        </div>
        <div class={`aa-ov-card aa-tone-${fitTone === "ok" ? "" : fitTone}`}>
          <dt>Memory</dt>
          <dd>
            {whatIf.fit === "killed" ? `${whatIf.runsKilled} runs too big` : whatIf.fit === "tight" ? "tight" : "fits"}
          </dd>
        </div>
      </dl>
      <p class={`aa-cost-fit aa-tone-${fitTone}`}>{FIT_WORDS[whatIf.fit]}</p>
      {isSame ? null : (
        <p class="aa-cost-command">
          <code>{whatIf.command}</code>
          <CopyButton text={whatIf.command} />
        </p>
      )}
    </div>
  );
}

interface WhatIfProps {
  name: string;
  page: PerformancePage;
  picked: string;
  /** CloudWatch's month of compute (the Compute line above), which the what-if starts from; null before it's read. */
  measured: number | null;
}

function WhatIfPart({ name, page, picked, measured }: WhatIfProps) {
  const choices = memoryChoices(page.basis, page.memory_mb);
  const asked = Number(picked);
  const [memory, setMemory] = useState(choices.includes(asked) ? asked : startingMemory(page));
  const pick = (next: number) => {
    setMemory(next);
    history.replaceState(null, "", functionPage(name, COST_TAB, { memory: String(next) }));
  };
  if (!page.runs.length) {
    return <p class="aa-b-note">{`No runs in the last ${page.window} to work a what-if out from.`}</p>;
  }
  const whatIf = memoryWhatIf(page, memory, measured);
  const share = Math.round((page.memory_peak_mb / page.memory_mb) * PERCENT);
  return (
    <section aria-label="With more or less memory">
      <h2 class="aa-ov-h">With more or less memory</h2>
      <p>
        {`Its ${page.runs.length.toLocaleString("en-US")} runs in the last ${page.window} say how much memory runs use and how long they take: the most one used was ${page.memory_peak_mb.toLocaleString("en-US")} MB of ${page.memory_mb.toLocaleString("en-US")} (${share}%).`}
        {page.memory_to_try ? ` ${page.memory_to_try.toLocaleString("en-US")} MB is worth trying.` : ""}
      </p>
      <Slider choices={choices} memory={memory} current={page.memory_mb} onPick={pick} />
      <Outcome whatIf={whatIf} current={page.memory_mb} />
      <p class="aa-quiet">
        {`An estimate at ${page.basis.prices}: the Compute line above, scaled by memory. Memory also sets the CPU (a full vCPU at ${page.basis.memory_per_vcpu.toLocaleString("en-US")} MB), so a run that waits on the network stays about as fast, and one that computes slows in proportion: the ranges are those two ends. Try it, then compare on the `}
        <a href={functionPage(name, PERFORMANCE_TAB)}>Performance tab</a>
        {" a day later."}
      </p>
    </section>
  );
}

/** The Cost tab of `name`'s page; memory= in the address is the size the what-if starts on. */
export function CostTab({ name, args }: { name: string; args: Record<string, string> }) {
  const functionRead = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}`);
  const now = new Date();
  const runsRead = useRead<PerformancePage>(performanceAddress(name, performanceWindow(args, now), now));
  const error = functionRead.error || runsRead.error;
  return (
    <div class="aa-ov">
      {error ? <p class="aa-status aa-bad">{`Couldn't read ${name}: ${error}`}</p> : null}
      {functionRead.data ? (
        <Workings page={functionRead.data} />
      ) : (
        <p class="aa-quiet">Reading CloudWatch's numbers for its cost…</p>
      )}
      {runsRead.data ? (
        <WhatIfPart
          name={name}
          page={runsRead.data}
          picked={args.memory ?? ""}
          measured={functionRead.data?.monthly_cost.compute ?? null}
        />
      ) : (
        <p class="aa-quiet">Reading its runs for the memory what-if…</p>
      )}
    </div>
  );
}
