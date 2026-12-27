/**
 * The Cost tab of a Lambda function's page: what it costs a month by part, each part's sum written out so the
 * estimate isn't taken on trust (the function's page, GET /api/lambda_functions/functions/<name>, read once with the
 * Overview), then a memory what-if worked out in the browser from its runs (the Performance tab's read, kept, so
 * switching tabs reads nothing again): a slider over the sizes Lambda allows, what each would cost a month, how long
 * runs might take (from as fast as now, for code that waits on the network, to slower in proportion to the CPU taken
 * away, for code that computes), whether the runs fit in it, and the command that sets it. The size picked is in the
 * address (memory=). Above the what-if, CostSuggestion says what AWS Compute Optimizer suggests, and sets the what-if
 * to its size on a click.
 */

import { useState } from "preact/hooks";
import type { FunctionPage } from "../../api/function";
import type { PerformancePage } from "../../api/performance";
import { CopyButton } from "../../blocks/actions";
import {
  askedDays,
  type DayWindow,
  dayArgs,
  dayQuery,
  isOver,
  isUsual,
  keptWindow,
  lastDays,
} from "../../lib/dayWindow";
import { LIST_DAY_LIMITS } from "../../lib/functionList";
import { issuesOf } from "../../lib/investigate";
import { costParts, monthlyTotal } from "../../lib/overview";
import { COST_TAB, functionPage, LAMBDA, LOGS_TAB, PERFORMANCE_TAB, SETTINGS_TAB } from "../../lib/pages";
import {
  changeWords,
  dollars,
  memoryChoices,
  memoryCurve,
  memoryWhatIf,
  runTime,
  startingMemory,
  type WhatIf,
} from "../../lib/performance";
import { MOST_DAYS } from "../../lib/timeWindow";
import { CodeText } from "../Coloured";
import { DaysPicker, PastDays } from "../DaysPicker";
import { B_NOTE, OV, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { Trouble } from "../nim/Said";
import { Counted, METER, METER_FILL, STRIP, Stat, type VerdictLink, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { CostCurve, CurveLegend } from "./CostCharts";
import { CostSuggestion } from "./CostSuggestion";
import { performanceAddress, performanceWindow } from "./PerformanceTab";

const OV_PART = [
  "aa-ov-part tw:[flex-basis:0] tw:min-w-[3px] tw:[:where(&).aa-ov-part-0]:bg-accent",
  "tw:[:where(&).aa-ov-part-1]:[background:color-mix(in_srgb,var(--accent)_55%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-2]:[background:color-mix(in_srgb,var(--accent)_30%,var(--line-2))]",
  "tw:[:where(&).aa-ov-part-3]:bg-line-2 tw:[:where(&).aa-ov-part-4]:bg-line-2",
  "tw:[:where(&).aa-ov-part-5]:bg-line-2",
].join(" ");
const COST_TABLE = [
  "aa-cost-table tw:w-full tw:mt-2.5 tw:mx-0 tw:mb-1.5 tw:[border-collapse:collapse] tw:text-[.82rem]",
  "tw:[&_:is(th,td)]:py-1.5 tw:[&_:is(th,td)]:px-2 tw:[&_:is(th,td)]:border-b",
  "tw:[&_:is(th,td)]:border-b-line tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:[vertical-align:top]",
  "tw:[&_thead_th]:text-muted tw:[&_thead_th]:text-[.7rem] tw:[&_thead_th]:font-semibold",
  "tw:[&_thead_th]:[letter-spacing:.05em] tw:[&_thead_th]:uppercase tw:[&_tbody_th]:font-semibold",
  "tw:[&:is(html_*)_tbody_th]:[text-transform:capitalize] tw:[&_tbody_th]:whitespace-nowrap",
  "tw:[&_code]:[font:.76rem_var(--mono)] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");
const COST_SLIDER = [
  "aa-cost-slider tw:grid tw:grid-cols-[auto_minmax(160px,1fr)_auto_auto] tw:gap-3 tw:items-center",
  "tw:my-2.5 tw:mx-0 tw:[&_label]:font-semibold tw:[&_label]:text-[.86rem] tw:[&_input]:w-full",
  "tw:[&_input]:accent-accent tw:[&_input:focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[&:is(html_*)_input:focus-visible]:[outline-offset:4px] tw:[&_input:focus-visible]:rounded-md",
  "tw:[&_output]:[font-style:normal] tw:[&_output]:[font-variant-caps:normal]",
  "tw:[&_output]:[font-variant-ligatures:normal] tw:[&_output]:[font-variant-east-asian:normal]",
  "tw:[&_output]:[font-variant-alternates:normal] tw:[&_output]:[font-variant-position:normal]",
  "tw:[&_output]:font-semibold tw:[&_output]:text-[1rem] tw:[&_output]:leading-[normal]",
  "tw:[&_output]:font-mono tw:[&_output]:[font-variant-numeric:tabular-nums] tw:[&_output]:min-w-[6em]",
  "tw:[@media(max-width:720px)]:grid-cols-[minmax(0,1fr)]",
].join(" ");
const OV_CARD = [
  "aa-ov-card tw:flex tw:flex-col tw:gap-0.5 tw:py-2.5 tw:px-3 tw:border tw:border-line",
  "tw:rounded-[10px] tw:bg-surface tw:[&_dt]:text-muted tw:[&_dt]:text-[.74rem] tw:[&_dd]:m-0",
  "tw:[&_dd]:text-[1.05rem] tw:[&_dd]:font-semibold tw:[&_dd]:[font-variant-numeric:tabular-nums]",
  "tw:[&.aa-tone-warn]:border-warn tw:[&.aa-tone-warn_dd]:text-warn tw:[&.aa-tone-bad]:border-bad",
  "tw:[&.aa-tone-bad_dd]:text-bad tw:[.aa-cost-outcome_&_span]:text-[.74rem]",
  "tw:[.aa-cost-outcome_&_span]:text-muted tw:[.aa-cost-outcome_&.aa-tone-warn_span]:text-warn",
].join(" ");
const COST_FIT = [
  "aa-cost-fit tw:m-0 tw:text-[.86rem] tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-warn]:text-warn",
  "tw:[&.aa-tone-ok]:text-ok",
].join(" ");
const COST_COMMAND = [
  "aa-cost-command tw:flex tw:items-start tw:gap-2 tw:m-0 tw:[&_code]:flex-1 tw:[&_code]:min-w-0",
  "tw:[&_code]:py-1.5 tw:[&_code]:px-2 tw:[&_code]:rounded-md tw:[&_code]:bg-paper",
  "tw:[&_code]:[font:.78rem_var(--mono)] tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");

const PERCENT = 100;
const FIT_WORDS: Record<string, string> = {
  killed: "Too small: a run used more than this, and Lambda kills a run that runs out of memory.",
  tight: "Tight: less than 30% room above the most a run used.",
  fits: "Room to spare above the most a run used.",
};

function Workings({ page }: { page: FunctionPage }) {
  const total = monthlyTotal(page);
  const parts = costParts(page);
  if (total === null) return <p class={B_NOTE}>No cost could be worked out: CloudWatch's numbers weren't read.</p>;
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="What it costs a month">
      <div class={OV_PANEL_HEAD}>
        <h2>{`Where the ${dollars(total)} goes`}</h2>
        <span>{`${page.prices} · CloudWatch's numbers for ${lastDays(page)}`}</span>
      </div>
      <div class="aa-ov-split tw:flex tw:gap-0.5 tw:h-3.5 tw:rounded-[7px] tw:overflow-hidden" aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.key} class={`${OV_PART} aa-ov-part-${index}`} style={{ flexGrow: part.share }} />
        ))}
      </div>
      <table class={COST_TABLE}>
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
              <td class="aa-cost-num tw:text-right tw:[font-variant-numeric:tabular-nums] tw:whitespace-nowrap">
                {dollars(working.cost)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class={QUIET}>
        An estimate, before the free tier (1M requests and 400,000 GB-seconds a month for the whole account).
      </p>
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
    <div class={COST_SLIDER}>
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
      <span class={QUIET}>{memory === current ? "what it has now" : `now ${current.toLocaleString("en-US")} MB`}</span>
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
    <div class="aa-cost-outcome tw:flex tw:flex-col tw:gap-2">
      <dl class="aa-ov-cards tw:grid tw:grid-cols-1 tw:gap-2 tw:m-0">
        <div class={OV_CARD}>
          <dt>Compute a month</dt>
          <dd>{costRange(whatIf)}</dd>
          <span class={QUIET}>
            {isSame ? "what it costs now" : `now ${dollars(whatIf.computeNow)} (${change} if as fast)`}
          </span>
        </div>
        <div class={OV_CARD}>
          <dt>Typical run</dt>
          <dd>{runRange(whatIf.typicalMs, whatIf.slowdown)}</dd>
        </div>
        <div class={`${OV_CARD}${whatIf.nearTimeout ? " aa-tone-warn" : ""}`}>
          <dt>1 in 100 takes, up to</dt>
          <dd>{runTime(whatIf.slowestMs)}</dd>
          {whatIf.nearTimeout ? <span>close to the timeout if it computes</span> : null}
        </div>
        <div class={`${OV_CARD} aa-tone-${fitTone === "ok" ? "" : fitTone}`}>
          <dt>Memory</dt>
          <dd>
            {whatIf.fit === "killed" ? `${whatIf.runsKilled} runs too big` : whatIf.fit === "tight" ? "tight" : "fits"}
          </dd>
        </div>
      </dl>
      <p class={`${COST_FIT} aa-tone-${fitTone}`}>{FIT_WORDS[whatIf.fit]}</p>
      {isSame ? null : (
        <p class={COST_COMMAND}>
          <code>
            <CodeText text={whatIf.command} />
          </code>
          <CopyButton text={whatIf.command} />
        </p>
      )}
    </div>
  );
}

interface WhatIfProps {
  name: string;
  page: PerformancePage;
  args: Record<string, string>;
  /** CloudWatch's month of compute (the Compute line above), which the what-if starts from; null before it's read. */
  measured: number | null;
}

/** Of the days picked, those whose runs are read: the last MOST_DAYS, since reading logs for longer takes too long. */
function runsDays(days: DayWindow): DayWindow {
  return { ...days, days: Math.min(days.days, MOST_DAYS) };
}

/** The runs the what-if reads, as options: the days picked, the end of a longer stretch that's over, else the usual. */
function runsArgs(args: Record<string, string>, days: DayWindow): Record<string, string> {
  if (days.days <= MOST_DAYS) return args;
  return days.until ? dayArgs(runsDays(days), days.days) : {};
}

function WhatIfPart({ name, page, args, measured }: WhatIfProps) {
  const picked = args.memory ?? "";
  const days = runsDays(askedDays(args, LIST_DAY_LIMITS));
  const during = isOver(days) ? lastDays(days) : `the last ${page.window}`;
  const choices = memoryChoices(page.basis, page.memory_mb);
  const asked = Number(picked);
  const [memory, setMemory] = useState(choices.includes(asked) ? asked : startingMemory(page));
  const pick = (next: number) => {
    setMemory(next);
    history.replaceState(null, "", functionPage(name, COST_TAB, { memory: String(next), ...keptWindow(args) }));
  };
  if (!page.runs.length) {
    return <p class={B_NOTE}>{`No runs in ${during} to work a what-if out from.`}</p>;
  }
  const whatIf = memoryWhatIf(page, memory, measured);
  const share = Math.round((page.memory_peak_mb / page.memory_mb) * PERCENT);
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="With more or less memory">
      <div class={OV_PANEL_HEAD}>
        <h2>With more or less memory</h2>
        <span>run time only · requests and logs don't change</span>
      </div>
      <p class="tw:mt-0">
        {`Its ${page.runs.length.toLocaleString("en-US")} runs in ${during} say how much memory runs use and how long they take: the most one used was ${page.memory_peak_mb.toLocaleString("en-US")} MB of ${page.memory_mb.toLocaleString("en-US")} (${share}%).`}
        {page.memory_to_try ? ` ${page.memory_to_try.toLocaleString("en-US")} MB is worth trying.` : ""}
      </p>
      <div class="aa-cost-whatif tw:grid tw:grid-cols-[minmax(0,1fr)_300px] tw:gap-6 tw:items-start">
        <div class="tw:min-w-0">
          <CostCurve
            points={memoryCurve(page, choices, measured)}
            now={page.memory_mb}
            nowCost={whatIf.computeNow}
            peak={page.memory_peak_mb}
            picked={memory}
            onPick={pick}
          />
          <CurveLegend />
          <Slider choices={choices} memory={memory} current={page.memory_mb} onPick={pick} />
        </div>
        <Outcome whatIf={whatIf} current={page.memory_mb} />
      </div>
      <p class={QUIET}>
        {`An estimate at ${page.basis.prices}: the Compute line above, scaled by memory. Memory also sets the CPU (a full vCPU at ${page.basis.memory_per_vcpu.toLocaleString("en-US")} MB), so a run that waits on the network stays about as fast, and one that computes slows in proportion: the ranges are those two ends. Try it, then compare on the `}
        <a href={functionPage(name, PERFORMANCE_TAB)}>Performance tab</a>
        {" a day later."}
      </p>
    </section>
  );
}

function verdictLinks(name: string, page: FunctionPage): VerdictLink[] {
  const [largest] = costParts(page);
  if (largest?.key === "logs")
    return [{ label: "Read what it logs", href: functionPage(name, LOGS_TAB), isPrimary: true }];
  if (largest?.key === "log_storage")
    return [{ label: "Settings: its log group", href: functionPage(name, SETTINGS_TAB), isPrimary: true }];
  return [];
}

function Strip({ page }: { page: FunctionPage }) {
  const total = monthlyTotal(page);
  if (total === null) return null;
  const parts = costParts(page);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Cost a month">
        <dd>
          <Counted value={total} format={dollars} />
          <small>estimate</small>
        </dd>
      </Stat>
      {parts.map((part, index) => (
        <Stat key={part.key} label={part.label} tone={index === 0 && page.cost_verdict?.tone === "warn" ? "warn" : ""}>
          <dd>
            <Counted value={part.dollars} format={dollars} />
            <small>{`${Math.round(part.share * PERCENT)}%`}</small>
          </dd>
          <div class={METER} aria-hidden="true">
            <i class={METER_FILL} style={{ width: `${part.share * PERCENT}%` }} />
          </div>
        </Stat>
      ))}
    </dl>
  );
}

/** The Cost tab of `name`'s page; memory= in the address is the size the what-if starts on, since= and until= its days. */
export function CostTab({ name, args }: { name: string; args: Record<string, string> }) {
  const days = askedDays(args, LIST_DAY_LIMITS);
  const query = isUsual(days, LIST_DAY_LIMITS) ? "" : `?${new URLSearchParams(dayQuery(days))}`;
  const functionRead = useRead<FunctionPage>(`api/${LAMBDA}/functions/${encodeURIComponent(name)}${query}`);
  const now = new Date();
  const runsRead = useRead<PerformancePage>(
    performanceAddress(name, performanceWindow(runsArgs(args, days), now), now),
  );
  const kept = keptWindow(args);
  const error = functionRead.error || runsRead.error;
  return (
    <div class={OV}>
      <div class="aa-ov-controls tw:flex tw:items-center tw:gap-2">
        <DaysPicker
          id="cost-days"
          days={days}
          limits={LIST_DAY_LIMITS}
          hrefFor={(window) => functionPage(name, COST_TAB, { memory: args.memory ?? "", ...window })}
          disabled={functionRead.reading}
        />
      </div>
      <PastDays days={days} now="Its settings and prices" />
      {error ? <Trouble>{`Couldn't read ${name}: ${error}`}</Trouble> : null}
      {functionRead.data?.cost_verdict ? (
        <VerdictPanel
          verdict={functionRead.data.cost_verdict}
          issues={issuesOf([], functionRead.data.cost_verdict)}
          links={verdictLinks(name, functionRead.data)}
        />
      ) : null}
      {functionRead.data ? <Strip page={functionRead.data} /> : null}
      {functionRead.data ? (
        <Workings page={functionRead.data} />
      ) : (
        <Waiting service="lambda_functions">Reading CloudWatch's numbers for its cost…</Waiting>
      )}
      {functionRead.data ? (
        <CostSuggestion
          name={name}
          current={functionRead.data.function.memory}
          asked={args.memory ?? ""}
          onUse={(memory) => {
            location.hash = functionPage(name, COST_TAB, { memory: String(memory), ...kept });
          }}
        />
      ) : null}
      {runsRead.data ? (
        <WhatIfPart
          key={args.memory ?? ""}
          name={name}
          page={runsRead.data}
          args={args}
          measured={functionRead.data?.monthly_cost.compute ?? null}
        />
      ) : (
        <p class={QUIET}>Reading its runs for the memory what-if…</p>
      )}
    </div>
  );
}
