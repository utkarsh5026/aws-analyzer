/**
 * A query the Query writer made: what it gets, what was wrong with the one it replaces, its numbers, each of its reads
 * (what it asks by key, what it filters after, its code, and what it finds, read when asked), the program that puts
 * several together, what to know before using it, and the index that would make it cheaper.
 */

import { ArrowRight, Code, Filter, KeyRound, Rows3, ScanLine } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { IndexIdea, ItemsPage } from "../../api/dynamodb";
import {
  type QueryDraft,
  type QueryProblem,
  type QueryStep,
  type WriterTurn,
  writerRowsAddress,
} from "../../api/queryWriter";
import { countWords } from "../../lib/apiPage";
import { humanSize } from "../../lib/progress";
import { indexCostWords } from "../../lib/queryAdvisor";
import { draftNumbers, moneyWords, stepWords, triedWords, unitsLabel, wasteWords } from "../../lib/queryWriter";
import { unitsWords } from "../../lib/tablePage";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { B_NOTE, GHOST, OV_ENTER, OV_PANEL, QUIET, SEG } from "../look";
import { Trouble } from "../nim/Said";
import { STRIP, Stat } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { CodeTabs } from "./CodeTabs";
import { Foot, readingWords, useMore } from "./ItemsGrid";
import { ItemsView } from "./ItemsView";

const CARD = `aa-qw-card ${OV_PANEL} tw:flex tw:flex-col tw:gap-4 tw:min-w-0 ${OV_ENTER}`;
const PART_HEAD = "tw:m-0 tw:mb-1.5 tw:text-[.92rem] tw:font-semibold";
const LINES = "tw:m-0 tw:pl-4.5 tw:flex tw:flex-col tw:gap-1 tw:text-[.88rem] tw:leading-[1.5]";
const PROBLEM = [
  "aa-qw-problem tw:grid tw:grid-cols-[26px_minmax(0,1fr)] tw:gap-x-2.5 tw:py-2.5 tw:text-[.9rem] tw:leading-[1.5]",
  "tw:[&+&]:border-t tw:[&+&]:border-line tw:[&_p]:m-0",
].join(" ");
const NUMBER = [
  "tw:grid tw:place-items-center tw:w-[22px] tw:h-[22px] tw:rounded-full tw:bg-accent-soft tw:text-accent-deep",
  "tw:text-[.74rem] tw:font-semibold tw:font-mono tw:[.aa-qw-problem_&]:bg-bad-soft tw:[.aa-qw-problem_&]:text-bad",
].join(" ");
const ASKS = [
  "aa-qw-asks tw:grid tw:grid-cols-[auto_auto_minmax(0,1fr)] tw:items-center tw:gap-x-2 tw:gap-y-1.5 tw:m-0",
  "tw:text-[.84rem] tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_code]:font-mono tw:[&_code]:text-[.82rem]",
  "tw:[&_code]:[overflow-wrap:anywhere]",
].join(" ");

function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section aria-label={title}>
      <h3 class={PART_HEAD}>{title}</h3>
      {children}
    </section>
  );
}

function Problems({ problems }: { problems: QueryProblem[] }) {
  if (!problems.length) return null;
  return (
    <Part title="What was wrong">
      <ol class="tw:m-0 tw:p-0 tw:list-none">
        {problems.map((problem, at) => (
          <li key={problem.what} class={PROBLEM}>
            <span class={NUMBER}>{at + 1}</span>
            <div class="tw:flex tw:flex-col tw:gap-0.5">
              <p class="tw:font-semibold">{problem.what}</p>
              {problem.why ? <p class="tw:text-muted">{problem.why}</p> : null}
              {problem.fix ? (
                <p class="tw:flex tw:items-baseline tw:gap-1.5 tw:text-ok">
                  <Icon of={ArrowRight} size={13} />
                  <span>{problem.fix}</span>
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Part>
  );
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (!lines.length) return null;
  return (
    <Part title={title}>
      <ul class={LINES}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Part>
  );
}

function Numbers({ draft }: { draft: QueryDraft }) {
  const numbers = draftNumbers(draft);
  const waste = wasteWords(numbers);
  const atLeast = numbers.isPartial ? "or more" : "";
  return (
    <dl class={`${STRIP} tw:[&_dd]:text-[1.1rem]`}>
      <Stat label="Finds now">
        <dd>
          {countWords(numbers.found)}
          <small>{atLeast || `item${numbers.found === 1 ? "" : "s"}`}</small>
        </dd>
      </Stat>
      <Stat label="Reads" tone={waste ? "warn" : ""}>
        <dd>
          {countWords(numbers.examined)}
          <small>{waste || atLeast || "nothing left out"}</small>
        </dd>
      </Stat>
      <Stat label="Takes">
        <dd>
          {unitsWords(numbers.units)}
          <small>{unitsLabel(numbers.units)}</small>
        </dd>
      </Stat>
      <Stat label="A thousand runs">
        <dd>
          {moneyWords(numbers)}
          {numbers.thousandRuns === null ? null : <small>estimate</small>}
        </dd>
      </Stat>
    </dl>
  );
}

const NO_HOME = { region: "", account: "" };

/** The table's own key, from the key a row opens by. */
function keysOfRow(pages: ItemsPage[]): string[] {
  const key = pages[0]?.rows[0]?.key;
  return key ? Object.keys(JSON.parse(key) as Record<string, unknown>) : [];
}

/** What a read finds, a page at a time, read by the server for this page only. */
function Rows({ table, step, ttlAttribute }: { table: string; step: QueryStep; ttlAttribute: string }) {
  const [open, setOpen] = useState("");
  const address = writerRowsAddress(table, step.read);
  const first = useRead<ItemsPage>(address);
  const more = useMore((start) => writerRowsAddress(table, step.read, start), address, first.data);
  const pages = first.data ? [first.data, ...more.pages] : [];
  if (first.error) return <Trouble>{first.error}</Trouble>;
  if (!first.data) return <Waiting service="dynamodb">Asking DynamoDB…</Waiting>;
  return (
    <div class="aa-qw-rows tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
      <ItemsView
        key={address}
        table={step.table}
        ttlAttribute={ttlAttribute}
        tableKeys={keysOfRow(pages)}
        home={NO_HOME}
        pages={pages}
        open={open}
        onOpen={(key) => setOpen(key === open ? "" : key)}
        status={
          <span class={QUIET} role="status">
            {readingWords(pages)}
          </span>
        }
        empty={<p class={B_NOTE}>{pages.at(-1)?.next ? "None of the items read so far match." : "No item matches."}</p>}
        foot={<Foot more={more} last={pages.at(-1)} />}
        isNarrow
      />
    </div>
  );
}

/** What a read asks for: by its key, which is what it reads, and by a filter, which only leaves items out. */
function Asks({ step }: { step: QueryStep }) {
  return (
    <dl class={ASKS}>
      {step.by ? (
        <>
          <Icon of={KeyRound} size={13} />
          <dt>by key</dt>
          <dd>
            <code>{step.by}</code>
          </dd>
        </>
      ) : (
        <>
          <Icon of={ScanLine} size={13} />
          <dt>reads</dt>
          <dd>every item of {step.index || step.table}</dd>
        </>
      )}
      {step.filter ? (
        <>
          <Icon of={Filter} size={13} />
          <dt>then keeps</dt>
          <dd>
            <code>{step.filter}</code>
          </dd>
        </>
      ) : null}
      {step.attributes ? (
        <>
          <Icon of={Rows3} size={13} />
          <dt>brings back</dt>
          <dd>
            <code>{step.attributes}</code>
          </dd>
        </>
      ) : null}
    </dl>
  );
}

interface StepProps {
  table: string;
  step: QueryStep;
  /** Its place among several reads, whose code is folded under the program's, 0 when it's the only one. */
  place: number;
  ttlAttribute: string;
}

function Step({ table, step, place, ttlAttribute }: StepProps) {
  const [isShown, setShown] = useState(false);
  const [isCoded, setCoded] = useState(false);
  return (
    <section
      class="aa-qw-step tw:flex tw:flex-col tw:gap-2.5 tw:min-w-0 tw:[&+&]:border-t tw:[&+&]:border-line tw:[&+&]:pt-4"
      aria-label={place ? `Read ${place}` : "The read"}
    >
      <div class="tw:flex tw:items-baseline tw:gap-2">
        {place ? <span class={NUMBER}>{place}</span> : null}
        <strong class="tw:text-[.92rem] tw:font-semibold">{stepWords(step)}</strong>
        <span class={`${QUIET} tw:[&]:text-[.8rem]`}>{step.why}</span>
      </div>
      <Asks step={step} />
      {step.notes.map((note) => (
        <p key={note} class={`${B_NOTE} aa-b-warn tw:text-[.84rem]`}>
          {note}
        </p>
      ))}
      {place && !isCoded ? null : <CodeTabs snippets={step.snippets} />}
      <div class="tw:flex tw:items-center tw:gap-3">
        <button type="button" class={GHOST} aria-expanded={isShown} onClick={() => setShown(!isShown)}>
          <Icon of={Rows3} />
          {isShown ? "Hide what it finds" : "See what it finds"}
        </button>
        {place ? (
          <button type="button" class={GHOST} aria-expanded={isCoded} onClick={() => setCoded(!isCoded)}>
            <Icon of={Code} />
            {isCoded ? "Hide its code" : "Show its code"}
          </button>
        ) : null}
        <span class={`${QUIET} tw:[&]:text-[.78rem]`}>{`Tried: ${triedWords(step)}`}</span>
      </div>
      {isShown ? <Rows table={table} step={step} ttlAttribute={ttlAttribute} /> : null}
    </section>
  );
}

function IndexOffer({ idea }: { idea: IndexIdea }) {
  const keys = idea.sort_key ? `${idea.partition_key}, then by ${idea.sort_key}` : idea.partition_key;
  return (
    <Part title={`An index on ${keys} would make it cheaper`}>
      <div class="tw:flex tw:flex-col tw:gap-2.5">
        <p class="tw:m-0 tw:text-[.88rem]">
          <strong class="tw:font-semibold">{indexCostWords(idea)}</strong>
          {` It would hold about ${countWords(idea.items)} item${idea.items === 1 ? "" : "s"}, ${humanSize(idea.size_bytes)}. Every write to them is written, and billed, on the index too.`}
        </p>
        {idea.notes.length ? (
          <ul class={`${LINES} tw:text-muted`}>
            {idea.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        <CodeCard code={idea.command} />
      </div>
    </Part>
  );
}

function Versions({ versions, shown, onPick }: { versions: WriterTurn[]; shown: number; onPick: (n: number) => void }) {
  if (versions.length < 2) return null;
  return (
    <fieldset class={`aa-qw-versions ${SEG}`} aria-label="Versions">
      {versions.map((turn, at) => (
        <button
          key={turn.number}
          type="button"
          class={turn.number === shown ? "aa-on" : ""}
          aria-pressed={turn.number === shown}
          title={turn.draft?.title}
          onClick={() => onPick(turn.number)}
        >
          {at + 1}
        </button>
      ))}
    </fieldset>
  );
}

interface QueryCardProps {
  table: string;
  ttlAttribute: string;
  turn: WriterTurn;
  versions: WriterTurn[];
  onPick: (number: number) => void;
}

export function QueryCard({ table, ttlAttribute, turn, versions, onPick }: QueryCardProps) {
  const { draft } = turn;
  if (!draft) return null;
  const isSeveral = draft.steps.length > 1;
  return (
    <article key={turn.number} class={CARD} aria-label={draft.title}>
      <header class="tw:flex tw:items-start tw:gap-3">
        <div class="tw:min-w-0">
          <h2 class="tw:m-0 tw:text-[1.12rem] tw:font-semibold tw:leading-snug">{draft.title}</h2>
          <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.9rem] tw:leading-[1.5]">{draft.summary}</p>
        </div>
        <span class="tw:ml-auto" />
        <Versions versions={versions} shown={turn.number} onPick={onPick} />
      </header>
      <Problems problems={draft.problems} />
      <Lines title="What changed" lines={draft.changes} />
      <Numbers draft={draft} />
      {draft.program ? (
        <Part title="The whole program">
          <CodeCard code={draft.program} language="python" />
        </Part>
      ) : null}
      {isSeveral ? <h3 class={`${PART_HEAD} tw:[&]:-mb-2`}>The reads it makes</h3> : null}
      {draft.steps.map((step, at) => (
        <Step key={step.read} table={table} step={step} place={isSeveral ? at + 1 : 0} ttlAttribute={ttlAttribute} />
      ))}
      <Lines title="Before you use it" lines={draft.cautions} />
      {draft.index ? <IndexOffer idea={draft.index} /> : null}
    </article>
  );
}
