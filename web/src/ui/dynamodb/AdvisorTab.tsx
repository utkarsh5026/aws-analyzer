/**
 * A table's Query advisor: what a program knows about the items it wants and the order it wants them in (the form), then
 * the answer: a sentence, the best way tried on the example given beside what reading the whole table takes, its code,
 * the index to add when no key fits, and why the other keys don't. What's asked is in the address.
 */

import { Check, Plus, Sparkle, X } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { AccessPath, AdvicePage, AdvisedWay, IndexIdea, TablePage } from "../../api/dynamodb";
import { countWords } from "../../lib/apiPage";
import { humanSize } from "../../lib/progress";
import {
  type AdviceNeed,
  adviceAddress,
  advisorRoute,
  comparedWords,
  finishedNeed,
  indexCostWords,
  needOf,
  smallMoney,
  triedWords,
  wayName,
  wayRoute,
  whyNoAdvice,
} from "../../lib/queryAdvisor";
import type { Route } from "../../lib/route";
import { type ItemFilter, pathName, unitsWords } from "../../lib/tablePage";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET, RUN } from "../look";
import { Trouble } from "../nim/Said";
import { STRIP, Stat, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";
import { BOX, FilterRow, Operators } from "./ItemsQueryBar";

const NAMES_LIST = "aa-ddb-names";
const EMPTY: ItemFilter = { attribute: "", op: "=", value: "" };
const DIRECTIONS = { "": "lowest first", "1": "highest or newest first" };
const LINE = "tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:text-[.88rem]";
const LEAD = "aa-ddb-lead tw:w-28 tw:text-muted tw:text-[.84rem]";
const FACTS = "tw:m-0 tw:p-0 tw:list-none tw:flex tw:flex-col tw:gap-1.5 tw:text-[.86rem] tw:leading-relaxed";
const PANEL_BODY = "tw:flex tw:flex-col tw:gap-3 tw:min-w-0";
const LINK = "tw:inline-flex tw:items-center tw:gap-1 tw:text-[.84rem] tw:font-medium tw:whitespace-nowrap";

function KnownRows({ known, onKnown }: { known: ItemFilter[]; onKnown: (known: ItemFilter[]) => void }) {
  return (
    <>
      {known.map((each, at) => (
        <div key={at} class={LINE}>
          <span class={LEAD}>{at ? "and" : "I know"}</span>
          <FilterRow
            filter={each}
            what="ask"
            list={NAMES_LIST}
            onChange={(changed) => onKnown(known.map((other, index) => (index === at ? changed : other)))}
            onDrop={() => onKnown(known.length > 1 ? known.filter((_, index) => index !== at) : [EMPTY])}
          />
        </div>
      ))}
      <div class={LINE}>
        <span class={LEAD} />
        <button
          type="button"
          class={`${GHOST} tw:inline-flex tw:items-center`}
          onClick={() => onKnown([...known, EMPTY])}
        >
          <Icon of={Plus} />
          Add another
        </button>
      </div>
    </>
  );
}

interface FormProps {
  need: AdviceNeed;
  names: string[];
  isReading: boolean;
  onAsk: (need: AdviceNeed) => void;
}

function NeedForm({ need, names, isReading, onAsk }: FormProps) {
  const [draft, setDraft] = useState<AdviceNeed>({ ...need, known: need.known.length ? need.known : [EMPTY] });
  const problem = whyNoAdvice(draft);
  const submit = (event: Event) => {
    event.preventDefault();
    if (!problem) onAsk(finishedNeed(draft));
  };
  return (
    <form class={`${OV_PANEL} aa-ddb-need tw:flex tw:flex-col tw:gap-2.5`} aria-label="What you need" onSubmit={submit}>
      <KnownRows known={draft.known} onKnown={(known) => setDraft({ ...draft, known })} />
      <div class={LINE}>
        <span class={LEAD}>and want</span>
        <input
          class={`${BOX} tw:w-24 tw:font-mono`}
          aria-label="How many items"
          inputMode="numeric"
          placeholder="all"
          value={draft.count}
          onInput={(event) => setDraft({ ...draft, count: event.currentTarget.value })}
        />
        <span class="tw:text-muted">of them, by</span>
        <input
          class={`${BOX} tw:w-44 tw:font-mono`}
          aria-label="Attribute to order by"
          placeholder="any order"
          list={NAMES_LIST}
          value={draft.order}
          onInput={(event) => setDraft({ ...draft, order: event.currentTarget.value })}
        />
        <Operators
          value={draft.isDescending ? "1" : ""}
          options={DIRECTIONS}
          label="Which end comes first"
          disabled={!draft.order}
          onPick={(direction) => setDraft({ ...draft, isDescending: direction === "1" })}
        />
      </div>
      <div class={`${LINE} tw:gap-3 tw:mt-1`}>
        <button type="submit" class={RUN} disabled={Boolean(problem) || isReading}>
          {isReading ? "Trying…" : "Find the best way"}
        </button>
        <span class={QUIET}>{problem || "Tries it on your example, which reads up to about 1 MB for each way."}</span>
      </div>
      <datalist id={NAMES_LIST}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </form>
  );
}

function Panel({ title, side, step, children }: PanelProps) {
  return (
    <section class={`${OV_PANEL} ${OV_ENTER}`} style={{ "--aa-step": step }} aria-label={title}>
      <div class={OV_PANEL_HEAD}>
        <h2>{title}</h2>
        {side ? <span>{side}</span> : null}
      </div>
      <div class={PANEL_BODY}>{children}</div>
    </section>
  );
}

interface PanelProps {
  title: string;
  side?: string;
  step: number;
  children: ComponentChildren;
}

function Numbers({ best, advice }: { best: AdvisedWay; advice: AdvicePage }) {
  const tried = best.measured;
  const compared = comparedWords(best, advice);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      {tried ? (
        <Stat label="This way, on your example" tone={tried.is_partial ? "warn" : ""}>
          <dd>
            {`${tried.is_partial ? "over " : ""}${unitsWords(tried.read_units)}`}
            <small>{`read unit${tried.read_units === 1 ? "" : "s"}`}</small>
          </dd>
          <span class="aa-ddb-tried tw:text-muted tw:text-[.76rem]">{triedWords(best)}</span>
        </Stat>
      ) : null}
      {advice.scan_units === null ? null : (
        <Stat label="Reading the whole table">
          <dd>
            {unitsWords(advice.scan_units)}
            <small>read units</small>
          </dd>
          <span class="tw:text-muted tw:text-[.76rem]">
            {advice.scan_cost === null ? "from its size" : `${smallMoney(advice.scan_cost)} each time, from its size`}
          </span>
        </Stat>
      )}
      {compared ? (
        <Stat label="So it reads" tone="ok">
          <dd>{compared.split(" ")[0]}</dd>
          <span class="tw:text-muted tw:text-[.76rem]">{compared.split(" ").slice(1).join(" ")}</span>
        </Stat>
      ) : null}
    </dl>
  );
}

/** What DynamoDB does with each condition of a way: finds items by it, checks it after, or leaves it to the program. */
function WayFacts({ way }: { way: AdvisedWay }) {
  const parts = [
    ["Finds them by", way.keys],
    ["Then checks", way.filters],
    ["You check", way.in_code],
  ] as const;
  return (
    <ul class={`${FACTS} aa-ddb-facts`}>
      {parts.map(([label, words]) =>
        words.length ? (
          <li key={label} class="tw:flex tw:gap-2">
            <span class={LEAD}>{label}</span>
            <code class="tw:text-[.82rem] tw:[overflow-wrap:anywhere]">{words.join(", ")}</code>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function BestWay({ way }: { way: AdvisedWay }) {
  return (
    <Panel title={wayName(way)} side="the code" step={2}>
      <WayFacts way={way} />
      <CodeTabs snippets={way.snippets} />
      {way.notes.length ? (
        <ul class={`${FACTS} tw:text-muted`}>
          {way.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

function IndexPanel({ idea, advice }: { idea: IndexIdea; advice: AdvicePage }) {
  const keys = idea.sort_key ? `${idea.partition_key}, then by ${idea.sort_key}` : idea.partition_key;
  return (
    <Panel title={`An index on ${keys}`} side="would answer it by key" step={3}>
      <p class="aa-ddb-index-cost tw:m-0 tw:text-[.88rem]">
        <strong class="tw:font-semibold">{indexCostWords(idea)}</strong>
        {` It would hold about ${countWords(idea.items)} item${idea.items === 1 ? "" : "s"}, ${humanSize(idea.size_bytes)}. Every write to them is written, and billed, on the index too.`}
      </p>
      {idea.notes.length ? (
        <ul class={`${FACTS} tw:text-muted`}>
          {idea.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <CodeCard code={idea.command} />
      <h3 class="tw:m-0 tw:text-[.86rem] tw:font-semibold">Then ask it like this</h3>
      <CodeTabs snippets={advice.index_snippets} />
    </Panel>
  );
}

function OtherKeys({ table, others, advice }: { table: string; others: AdvisedWay[]; advice: AdvicePage }) {
  if (!others.length && !advice.refused.length) return null;
  return (
    <Panel title="The other keys" step={4}>
      <ul class={`${FACTS} aa-ddb-others`}>
        {others.map((way) => (
          <li key={way.index} class="tw:flex tw:items-baseline tw:gap-2">
            <Icon of={Check} size={13} />
            <strong class="tw:font-semibold">{pathName(way)}</strong>
            <span class="tw:text-muted">
              {`works too: ${way.measured ? `${unitsWords(way.measured.read_units)} read units, ` : ""}${triedWords(way)}`}
            </span>
            <a class={LINK} href={wayRoute(table, way)}>
              See them
            </a>
          </li>
        ))}
        {advice.refused.map((each) => (
          <li key={each.index} class="tw:flex tw:items-baseline tw:gap-2">
            <Icon of={X} size={13} />
            <strong class="tw:font-semibold">{pathName(each)}</strong>
            <span class="tw:text-muted">{each.why}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Advice({ table, advice }: { table: string; advice: AdvicePage }) {
  const [best, ...others] = advice.ways;
  if (!best) return null;
  const isScan = best.kind === "scan";
  const index = advice.index ? <IndexPanel idea={advice.index} advice={advice} /> : null;
  return (
    <div class="aa-ddb-advice tw:flex tw:flex-col tw:gap-3.5">
      <VerdictPanel
        verdict={advice.verdict}
        links={[{ label: "See these items", href: wayRoute(table, best), isPrimary: !isScan }]}
      />
      <Numbers best={best} advice={advice} />
      {isScan ? index : null}
      {advice.no_index ? <p class={QUIET}>{advice.no_index}</p> : null}
      <BestWay way={best} />
      {isScan ? null : index}
      <OtherKeys table={table} others={others} advice={advice} />
      <span
        class={QUIET}
      >{`Working this out used ${unitsWords(advice.spent)} read unit${advice.spent === 1 ? "" : "s"}.`}</span>
    </div>
  );
}

/** One question per key, to start from: 'pk is …'. */
function Starters({ paths, onPick }: { paths: AccessPath[]; onPick: (path: AccessPath) => void }) {
  return (
    <p class={`${QUIET} aa-ddb-starters tw:flex tw:flex-wrap tw:items-center tw:gap-2`}>
      <Icon of={Sparkle} />
      This table's keys are
      {paths.map((path) => (
        <button key={path.index} type="button" class={GHOST} onClick={() => onPick(path)}>
          <code>{[path.partition_key, path.sort_key].filter(Boolean).join(" + ")}</code>
        </button>
      ))}
      but ask by whatever your program has.
    </p>
  );
}

/** The Query advisor tab of `page`'s table, answering what `route` asks, if anything. */
export function AdvisorTab({ page, route }: { page: TablePage; route: Route }) {
  const { name } = page.table;
  const need = needOf(route.args);
  const [started, setStarted] = useState<AdviceNeed | null>(null);
  const asked = whyNoAdvice(need) ? null : adviceAddress(name, need);
  const read = useRead<AdvicePage>(asked);
  const keys = page.paths.flatMap((path) => [path.partition_key, path.sort_key]).filter(Boolean);
  const names = [...new Set([...keys, ...(read.data?.attributes ?? [])])];

  const ask = (next: AdviceNeed) => {
    if (adviceAddress(name, next) === asked) read.readAgain();
    else location.hash = advisorRoute(name, next);
  };
  const start = (path: AccessPath) =>
    setStarted({
      ...need,
      known: [path.partition_key, path.sort_key].filter(Boolean).map((attribute) => ({ ...EMPTY, attribute })),
    });
  return (
    <>
      <NeedForm
        key={started ? JSON.stringify(started) : (asked ?? "new")}
        need={started ?? need}
        names={names}
        isReading={read.reading}
        onAsk={(next) => {
          setStarted(null);
          ask(next);
        }}
      />
      {asked ? null : <Starters paths={page.paths} onPick={start} />}
      {read.error ? <Trouble>{read.error}</Trouble> : null}
      {!read.data && read.reading ? <Waiting service="dynamodb">Trying each key on your example…</Waiting> : null}
      {read.data ? <Advice table={name} advice={read.data} /> : null}
    </>
  );
}
