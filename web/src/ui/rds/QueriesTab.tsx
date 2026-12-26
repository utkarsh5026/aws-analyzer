/**
 * The Queries tab: the statements that kept an instance busy over the last day (GET /api/rds/load, read when the tab is
 * first opened), each with its share of the load coloured by what it waited for, then the SQL that answers what only the
 * database knows. The statements come with their values taken out, and nothing here is run: each question is SQL to copy.
 */

import type { DatabasePage, LoadPage, PageMember, PageQuery } from "../../api/rds";
import type { SqlQuestion } from "../../api/redshift";
import { databasePage, latencyWords, loadAddress, QUERIES_TAB, rateWords, waitShares, waitsOf } from "../../lib/rds";
import { shareWords } from "../../lib/redshift";
import { SqlBlock, SqlText } from "../athena/parts";
import { CodeCard } from "../CodeCard";
import { FL_TABLE } from "../listLook";
import { OV_H, OV_PANEL, QUIET, SEG } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { partColour, VerdictPanel } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";

const PERCENT = 100;
const GRID = "tw:grid tw:grid-cols-[minmax(0,1fr)_15rem_7rem_6rem] tw:gap-5 tw:px-4.5";
const LINE = `aa-db-query ${GRID} tw:items-start tw:py-3 tw:border-t tw:border-line`;
const HEADS = `${GRID} tw:py-2.5 tw:text-[.78rem] tw:text-muted`;
const SQL = [
  "tw:font-mono tw:text-[.8rem] tw:leading-[1.55] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]",
  "tw:max-h-[9.5em] tw:overflow-auto",
].join(" ");
const NUMBER = "tw:text-[.86rem] tw:text-right tw:[font-variant-numeric:tabular-nums]";

/** Which instance's statements are shown, when there's more than one. */
function MemberPicker({ page, picked }: { page: DatabasePage; picked: PageMember }) {
  if (page.members.length < 2) return null;
  return (
    <nav class={`${SEG} aa-db-members-pick tw:w-fit`} aria-label="Whose queries">
      {page.members.map((member) => (
        <a
          key={member.name}
          class={member.name === picked.name ? "aa-on" : ""}
          aria-current={member.name === picked.name ? "true" : undefined}
          href={databasePage(page.database.ref, QUERIES_TAB, { member: member.name })}
        >
          {`${member.name} · ${member.is_writer ? "writer" : "reader"}`}
        </a>
      ))}
    </nav>
  );
}

function QueryLine({ query, waits, widest }: { query: PageQuery; waits: { says: string }[]; widest: number }) {
  return (
    <li class={LINE}>
      <div class={SQL}>
        <SqlText sql={query.text} />
      </div>
      <div>
        <span class="tw:text-[.95rem] tw:font-semibold">{shareWords(query.share)}</span>
        <span class="tw:ml-1.5 tw:text-[.78rem] tw:text-muted">{query.waits[0]?.says}</span>
        <div class="tw:flex tw:h-2 tw:mt-1.5 tw:rounded-[4px] tw:overflow-hidden tw:bg-paper-2" aria-hidden="true">
          {waitShares(query, waits).map((part) => (
            <i
              key={part.says}
              title={part.says}
              style={{
                width: `${(part.share / widest) * PERCENT}%`,
                background: partColour(waits.findIndex((wait) => wait.says === part.says)),
              }}
            />
          ))}
        </div>
      </div>
      <span class={NUMBER}>{rateWords(query.calls_per_second)}</span>
      <span class={NUMBER}>{latencyWords(query.ms_per_call)}</span>
    </li>
  );
}

function Statements({ load }: { load: LoadPage }) {
  const waits = waitsOf(load);
  const widest = Math.max(...load.queries.map((query) => query.share));
  return (
    <section aria-label="The heaviest statements">
      <div class="tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:mb-2.5 tw:text-[.8rem] tw:text-muted">
        {waits.map((wait, place) => (
          <span key={wait.says} class="tw:inline-flex tw:items-center tw:gap-1.5">
            <i class="tw:w-2.5 tw:h-2.5 tw:rounded-[2px]" style={{ background: partColour(place) }} />
            {wait.says}
          </span>
        ))}
      </div>
      <div class={`${FL_TABLE} aa-db-queries`}>
        <div class={HEADS}>
          <span>Statement, its values taken out</span>
          <span>Share of the load</span>
          <span class="tw:text-right">Runs</span>
          <span class="tw:text-right">Each takes</span>
        </div>
        <ol class="tw:m-0 tw:p-0 tw:list-none">
          {load.queries.map((query) => (
            <QueryLine key={query.id} query={query} waits={waits} widest={widest} />
          ))}
        </ol>
      </div>
      <p class={`${QUIET} tw:mt-2.5`}>
        Load is how many sessions were at work or waiting at once. A statement high here is worth an index, or fewer
        calls, before a bigger instance.
      </p>
    </section>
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

function Load({ page, member }: { page: DatabasePage; member: PageMember }) {
  const read = useRead<LoadPage>(member.load_days ? loadAddress(page.database.ref, member.name) : null);
  if (!member.load_days) return <NotRecorded member={member} />;
  if (read.error) return <Trouble>{`Couldn't read what keeps ${member.name} busy: ${read.error}`}</Trouble>;
  if (!read.data) return <Waiting service="rds">Reading the statements behind its load…</Waiting>;
  return (
    <>
      <VerdictPanel verdict={read.data.verdict} links={[]} />
      {read.data.queries.length ? <Statements load={read.data} /> : null}
    </>
  );
}

function Question({ question, isOpen }: { question: SqlQuestion; isOpen: boolean }) {
  return (
    <details class={`${OV_PANEL} aa-db-question`} open={isOpen}>
      <summary class="tw:cursor-pointer tw:font-semibold tw:text-[.95rem]">{question.question}</summary>
      <p class="tw:mt-2 tw:mb-2.5 tw:text-[.86rem] tw:text-muted">{question.reads_as}</p>
      <SqlBlock sql={question.sql} />
    </details>
  );
}

function Questions({ page }: { page: DatabasePage }) {
  if (!page.questions.length) return null;
  return (
    <section class="aa-db-questions" aria-label="Ask the database">
      <h2 class={OV_H}>Ask the database</h2>
      <p class={`${QUIET} tw:mb-3`}>
        Only the database knows these, and this page never signs in to it. Copy one into the client you use.
      </p>
      <div class="tw:flex tw:flex-col tw:gap-3">
        {page.questions.map((question, place) => (
          <Question key={question.question} question={question} isOpen={place === 0} />
        ))}
      </div>
    </section>
  );
}

export function QueriesTab({ page, asked }: { page: DatabasePage; asked: string }) {
  const member = page.members.find((each) => each.name === asked) ?? page.members[0];
  return (
    <>
      {member ? <MemberPicker page={page} picked={member} /> : null}
      {member && !page.database.is_stopped ? (
        <Load key={member.name} page={page} member={member} />
      ) : (
        <Nothing>
          {member ? "It's stopped, so nothing runs on it." : "It has no instances, so nothing runs on it."}
        </Nothing>
      )}
      <Questions page={page} />
    </>
  );
}
