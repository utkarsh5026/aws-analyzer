/**
 * The Queries tab (GET /api/rds/load, read when it's first opened): an instance's load over the last day against its vCPUs
 * (LoadChart.tsx), the statements behind it beside the one picked (query=), with what helps it and its EXPLAIN, then the
 * SQL that answers what only the database knows. Statements come with their values taken out, and nothing here is run.
 */

import { useState } from "preact/hooks";
import type { DatabasePage, LoadPage, PageMember, PageQuery } from "../../api/rds";
import { keptWindow } from "../../lib/dayWindow";
import {
  databasePage,
  latencyWords,
  loadAddress,
  loadWindowOf,
  QUERIES_TAB,
  rateWords,
  sessionsWords,
  waitColour,
  waitShares,
  waitsOf,
} from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { describeWindow } from "../../lib/timeWindow";
import { SqlBlock, SqlText } from "../athena/parts";
import { CodeCard } from "../CodeCard";
import { OV_H, OV_PANEL, OV_PANEL_HEAD, QUIET, SEG } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { LoadChart } from "./LoadChart";

const PERCENT = 100;
const LINE = [
  "aa-db-query tw:grid tw:grid-cols-[3.2rem_minmax(0,1fr)] tw:gap-3 tw:py-3 tw:px-4.5 tw:border-t tw:border-line",
  "tw:text-ink! tw:no-underline tw:motion-safe:[transition:background-color_.15s] tw:hover:bg-paper",
  "tw:border-l-2 tw:border-l-transparent tw:[&.aa-on]:bg-paper tw:[&.aa-on]:border-l-accent",
].join(" ");
const SQL = [
  "tw:font-mono tw:text-[.82rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:max-h-[12em] tw:overflow-auto",
].join(" ");
const MEMBER = [
  "tw:py-1.5 tw:px-3.5 tw:text-[.84rem] tw:text-muted! tw:no-underline tw:[&+&]:border-l tw:[&+&]:border-line-2",
  "tw:hover:bg-paper tw:[&.aa-on]:bg-paper-2 tw:[&.aa-on]:text-ink! tw:[&.aa-on]:font-semibold",
].join(" ");
const SMALL_HEAD = "tw:m-0 tw:text-[.88rem] tw:font-semibold";
type Args = Record<string, string>;

const QUESTION = [
  "aa-db-question tw:block tw:w-full tw:py-2.5 tw:px-4.5 tw:border-0 tw:border-l-2 tw:border-transparent tw:bg-transparent",
  "tw:text-left tw:font-sans tw:text-[.88rem] tw:text-ink tw:cursor-pointer tw:hover:bg-paper",
  "tw:[&.aa-on]:bg-paper tw:[&.aa-on]:border-accent tw:[&.aa-on]:font-semibold",
].join(" ");

/** Which instance's statements are shown, when there's more than one. */
function MemberPicker({ page, picked, args }: { page: DatabasePage; picked: PageMember; args: Args }) {
  if (page.members.length < 2) return null;
  return (
    <nav class={`${SEG} aa-db-members-pick tw:w-fit`} aria-label="Whose queries">
      {page.members.map((member) => (
        <a
          key={member.name}
          class={`${MEMBER}${member.name === picked.name ? " aa-on" : ""}`}
          aria-current={member.name === picked.name ? "true" : undefined}
          href={databasePage(page.database.ref, QUERIES_TAB, { member: member.name, ...keptWindow(args) })}
        >
          {`${member.name} · ${member.is_writer ? "writer" : "reader"}`}
        </a>
      ))}
    </nav>
  );
}

interface LineProps {
  page: DatabasePage;
  load: LoadPage;
  query: PageQuery;
  isOn: boolean;
  args: Args;
}

/** One statement: its share, its text and a bar of what it waited for, on the scale of the heaviest. */
function QueryLine({ page, load, query, isOn, args }: LineProps) {
  const widest = Math.max(...load.queries.map((each) => each.share));
  return (
    <li>
      <a
        class={`${LINE}${isOn ? " aa-on" : ""}`}
        aria-current={isOn ? "true" : undefined}
        href={databasePage(page.database.ref, QUERIES_TAB, {
          member: load.member,
          query: query.id,
          ...keptWindow(args),
        })}
      >
        <span class="tw:text-[1.15rem] tw:leading-tight tw:font-semibold tw:[font-variant-numeric:tabular-nums]">
          {shareWords(query.share)}
        </span>
        <span class="tw:min-w-0">
          <code class="tw:text-[.8rem] tw:leading-[1.5] tw:line-clamp-2">
            <SqlText sql={query.text} />
          </code>
          <WaitBar query={query} load={load} of={widest} />
          <span class="tw:block tw:mt-1.5 tw:text-[.78rem] tw:text-muted">{query.waits[0]?.says}</span>
        </span>
      </a>
    </li>
  );
}

/** What a statement waited for, a part each in its colour; `of` is the share that fills the bar. */
function WaitBar({ query, load, of }: { query: PageQuery; load: LoadPage; of: number }) {
  return (
    <span class="tw:flex tw:h-1.5 tw:mt-2 tw:rounded-[3px] tw:overflow-hidden tw:bg-paper-2" aria-hidden="true">
      {waitShares(query, waitsOf(load)).map((part) => (
        <i key={part.says} style={{ width: `${(part.share / of) * PERCENT}%`, background: waitColour(part.says) }} />
      ))}
    </span>
  );
}

function Fact({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <b class="tw:block tw:text-[1.02rem] tw:leading-tight tw:font-semibold tw:whitespace-nowrap">{value}</b>
      <span class="tw:text-[.76rem] tw:text-muted">{label}</span>
    </div>
  );
}

/** The picked statement: its text whole, how often and how long, what it waits for, what helps, and its EXPLAIN. */
function StatementPanel({ load, query }: { load: LoadPage; query: PageQuery }) {
  const { says, without, explain } = query.help;
  return (
    <section
      class={`${OV_PANEL} aa-db-statement tw:sticky tw:top-4 tw:max-h-[calc(100vh-2rem)] tw:overflow-auto`}
      aria-label="The statement picked"
    >
      <div class={SQL}>
        <SqlText sql={query.text} />
      </div>
      <div class="tw:grid tw:grid-cols-3 tw:gap-3 tw:my-4 tw:py-3 tw:border-y tw:border-line">
        <Fact value={rateWords(query.calls_per_second)} label="runs" />
        <Fact value={latencyWords(query.ms_per_call)} label="each one takes" />
        <Fact value={sessionsWords(query.load)} label="at work at once" />
      </div>
      <h3 class={SMALL_HEAD}>Where its time goes</h3>
      <WaitBar query={query} load={load} of={query.share} />
      <ul class="tw:mt-2 tw:mb-4 tw:p-0 tw:list-none tw:text-[.84rem]">
        {waitShares(query, waitsOf(load)).map((part) => (
          <li key={part.says} class="tw:flex tw:items-center tw:gap-2 tw:py-0.5">
            <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[2px] tw:flex-none" style={{ background: waitColour(part.says) }} />
            {part.says}
            <span class="tw:ml-auto tw:text-muted">{shareWords(part.share / query.share)}</span>
          </li>
        ))}
      </ul>
      {says || without ? <h3 class={SMALL_HEAD}>What would help</h3> : null}
      {says ? <p class="tw:mt-1 tw:mb-2 tw:text-[.88rem]">{says}</p> : null}
      {without ? <p class="tw:mt-0 tw:mb-4 tw:text-[.84rem] tw:text-muted">{without}</p> : null}
      {explain ? (
        <>
          <h3 class={SMALL_HEAD}>See how it runs</h3>
          <p class="tw:mt-1 tw:mb-2 tw:text-[.84rem] tw:text-muted">
            Put real values in first. EXPLAIN only shows the plan: it doesn't run the statement.
          </p>
          <SqlBlock sql={explain} />
        </>
      ) : null}
    </section>
  );
}

function Statements({ page, load, picked, args }: Omit<LineProps, "query" | "isOn"> & { picked: PageQuery }) {
  return (
    <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_400px] tw:items-start tw:gap-4.5">
      <section
        class={`${OV_PANEL} aa-db-queries tw:px-0! tw:pb-0! tw:overflow-hidden`}
        aria-label="The heaviest statements"
      >
        <div class={`${OV_PANEL_HEAD} tw:px-4.5 tw:pb-2`}>
          <h2>What keeps it busy</h2>
          <span>share of its load, with the values taken out</span>
        </div>
        <ol class="tw:m-0 tw:p-0 tw:list-none">
          {load.queries.map((query) => (
            <QueryLine key={query.id} page={page} load={load} query={query} args={args} isOn={query.id === picked.id} />
          ))}
        </ol>
      </section>
      <StatementPanel key={picked.id} load={load} query={picked} />
    </div>
  );
}

/** How to turn on the record of its queries, when it's off. */
function NotRecorded({ member }: { member: PageMember }) {
  const command =
    `aws rds modify-db-instance --db-instance-identifier ${member.name} --enable-performance-insights ` +
    "--performance-insights-retention-period 7 --apply-immediately";
  return (
    <section class={`${OV_PANEL} aa-db-dark`} aria-label="Its queries aren't recorded">
      <h2 class={OV_H}>{`${member.name} doesn't record which queries keep it busy`}</h2>
      <p class="tw:mt-0 tw:mb-3 tw:text-[.88rem]">
        Performance Insights does, and a week of it is free. It doesn't restart the database, and the smallest instance
        classes can't have it.
      </p>
      <CodeCard code={command} />
    </section>
  );
}

function Load({ page, member, args }: { page: DatabasePage; member: PageMember; args: Args }) {
  const now = new Date();
  const window = loadWindowOf(args, now);
  const words = describeWindow(window, now).label;
  const read = useRead<LoadPage>(member.load_days ? loadAddress(page.database.ref, member.name, window, now) : null);
  if (!member.load_days) return <NotRecorded member={member} />;
  if (read.error) return <Trouble>{`Couldn't read what keeps ${member.name} busy: ${read.error}`}</Trouble>;
  if (!read.data) return <Waiting service="rds">Reading the statements behind its load…</Waiting>;
  const load = read.data;
  const picked = load.queries.find((query) => query.id === args.query) ?? load.queries[0];
  return (
    <>
      <VerdictPanel verdict={load.verdict} links={[]} />
      {load.notes.map((note) => (
        <p key={note} class={QUIET}>
          {note}
        </p>
      ))}
      {picked && load.history ? <LoadChart load={load} history={load.history} picked={picked} when={words} /> : null}
      {picked ? <Statements page={page} load={load} picked={picked} args={args} /> : null}
    </>
  );
}

/** What only the database knows: the questions on the left, the picked one's SQL on the right. */
function Questions({ page }: { page: DatabasePage }) {
  const [place, setPlace] = useState(0);
  const picked = page.questions[place];
  if (!picked) return null;
  return (
    <section class={`${OV_PANEL} aa-db-questions tw:p-0! tw:overflow-hidden`} aria-label="Ask the database">
      <div class={`${OV_PANEL_HEAD} tw:py-3 tw:px-4.5 tw:border-b tw:border-line`}>
        <h2>Ask the database</h2>
        <span>SQL to copy into your own client: this page never signs in</span>
      </div>
      <div class="tw:grid tw:grid-cols-[272px_minmax(0,1fr)]">
        <div class="tw:py-2 tw:border-r tw:border-line">
          {page.questions.map((question, index) => (
            <button
              key={question.question}
              type="button"
              class={`${QUESTION}${index === place ? " aa-on" : ""}`}
              aria-pressed={index === place}
              onClick={() => setPlace(index)}
            >
              {question.question}
            </button>
          ))}
        </div>
        <div class="tw:py-3.5 tw:px-5 tw:min-w-0">
          <p class="tw:mt-0 tw:mb-2.5 tw:text-[.88rem]">{picked.reads_as}</p>
          <SqlBlock sql={picked.sql} />
        </div>
      </div>
    </section>
  );
}

export function QueriesTab({ page, args }: { page: DatabasePage; args: Args }) {
  const member = page.members.find((each) => each.name === args.member) ?? page.members[0];
  return (
    <>
      {member ? <MemberPicker page={page} picked={member} args={args} /> : null}
      {member && !page.database.is_stopped ? (
        <Load key={member.name} page={page} member={member} args={args} />
      ) : (
        <Nothing>
          {member ? "It's stopped, so nothing runs on it." : "It has no instances, so nothing runs on it."}
        </Nothing>
      )}
      <Questions page={page} />
    </>
  );
}
