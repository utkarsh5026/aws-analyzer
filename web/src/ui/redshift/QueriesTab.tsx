/**
 * The Queries tab: where queries' time went and how long they take, from CloudWatch, then what Redshift's own Advisor
 * suggests, then the SQL that answers what only the database knows (which query, whose, on which table). None of it is
 * run here: each question is SQL to copy into the query editor.
 */

import { Fragment } from "preact";
import type { Advice, SqlQuestion, WarehousePage } from "../../api/redshift";
import { daysWords } from "../../lib/dayWindow";
import { shareWords } from "../../lib/redshift";
import { SqlBlock } from "../athena/parts";
import { CodeCard } from "../CodeCard";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { OV_H, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { METER, METER_FILL, whole } from "../overview/Parts";
import { StageBar, StageRows } from "./Stages";

const PERCENT = 100;
const PAIR = "tw:grid tw:grid-cols-2 tw:gap-4.5 tw:items-start";
const IMPACT_WORDS: Record<string, { words: string; tone: string }> = {
  HIGH: { words: "Matters much", tone: "bad" },
  MEDIUM: { words: "Matters some", tone: "warn" },
  LOW: { words: "Matters a little", tone: "idle" },
};

function TimeSpent({ page }: { page: WarehousePage }) {
  return (
    <section class={`${OV_PANEL} aa-rs-stages`} aria-label="Where their time went">
      <div class={OV_PANEL_HEAD}>
        <h2>Where their time went</h2>
        <span>{`${daysWords(page)}`}</span>
      </div>
      {page.stages.length ? (
        <>
          <StageBar page={page} />
          <StageRows page={page} />
          <p class="tw:mt-3 tw:mb-0 tw:text-muted tw:text-[.82rem] tw:leading-normal">
            Waiting in line is the only part that isn't work: a query is ready, and every slot to run one is taken.
          </p>
        </>
      ) : (
        <p class={QUIET}>CloudWatch has no query times for it in this window.</p>
      )}
    </section>
  );
}

function outcomeWords(page: WarehousePage): string {
  const failed = page.numbers.failed;
  if (failed === null) return "CloudWatch doesn't count a single-node cluster's queries.";
  return failed ? `${whole(failed)} queries failed.` : "No query failed.";
}

function HowLong({ page }: { page: WarehousePage }) {
  const total = page.lengths.reduce((sum, part) => sum + part.amount, 0);
  return (
    <section class={`${OV_PANEL} aa-rs-lengths`} aria-label="How long they take">
      <div class={OV_PANEL_HEAD}>
        <h2>How long they take</h2>
        <span>{total ? `about ${whole(total)} queries` : ""}</span>
      </div>
      {total ? (
        <dl class="tw:m-0 tw:text-[.88rem]">
          {page.lengths.map((part) => (
            <Fragment key={part.key}>
              <dt class="tw:flex tw:justify-between tw:gap-3 tw:mt-2.5">
                {part.label}
                <span class="tw:text-muted">{`${whole(part.amount)} · ${shareWords(part.share)}`}</span>
              </dt>
              <dd class="tw:m-0">
                <div class={`${METER} tw:mt-1.5!`} aria-hidden="true">
                  <i class={METER_FILL} style={{ width: `${part.share * PERCENT}%` }} />
                </div>
              </dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p class={QUIET}>{outcomeWords(page)}</p>
      )}
    </section>
  );
}

function Suggestion({ advice }: { advice: Advice }) {
  const impact = IMPACT_WORDS[advice.impact];
  return (
    <li class={`${OV_PANEL} tw:flex tw:flex-col tw:gap-2`}>
      <div class={OV_PANEL_HEAD}>
        <h3 class="tw:m-0 tw:text-[.95rem] tw:font-semibold">{advice.title}</h3>
        {impact ? (
          <span class={`${FL_STATUS} aa-tone-${impact.tone}`}>
            <span class={FL_STATUS_DOT} aria-hidden="true" />
            {impact.words}
          </span>
        ) : null}
      </div>
      <p class="tw:m-0 tw:text-[.88rem]">{advice.says}</p>
      {advice.commands.map((command) =>
        command.startsWith("aws ") ? (
          <CodeCard key={command} code={command} />
        ) : (
          <SqlBlock key={command} sql={command} />
        ),
      )}
    </li>
  );
}

function Advisor({ advice }: { advice: Advice[] }) {
  if (!advice.length) return null;
  return (
    <section class="aa-rs-advice" aria-label="What Redshift's Advisor suggests">
      <h2 class={OV_H}>What Redshift's Advisor suggests</h2>
      <ul class="tw:flex tw:flex-col tw:gap-3 tw:m-0 tw:p-0 tw:list-none">
        {advice.map((each) => (
          <Suggestion key={each.title} advice={each} />
        ))}
      </ul>
    </section>
  );
}

function Question({ question, isOpen }: { question: SqlQuestion; isOpen: boolean }) {
  return (
    <details class={`${OV_PANEL} aa-rs-question`} open={isOpen}>
      <summary class="tw:cursor-pointer tw:font-semibold tw:text-[.95rem]">{question.question}</summary>
      <p class="tw:mt-2 tw:mb-2.5 tw:text-[.86rem] tw:text-muted">{question.reads_as}</p>
      <SqlBlock sql={question.sql} />
    </details>
  );
}

function Questions({ page }: { page: WarehousePage }) {
  return (
    <section class="aa-rs-questions" aria-label="Ask the database">
      <h2 class={OV_H}>Ask the database</h2>
      <p class={`${QUIET} tw:mb-3`}>
        Only the database knows which query is slow and whose it is. This page never runs these: paste them in
        Redshift's query editor. Without the sys:monitor role you see your own queries only, and on Serverless each run
        is billed.
      </p>
      <div class="tw:flex tw:flex-col tw:gap-3">
        {page.questions.map((question, place) => (
          <Question key={question.question} question={question} isOpen={place === 0} />
        ))}
      </div>
    </section>
  );
}

export function QueriesTab({ page }: { page: WarehousePage }) {
  return (
    <>
      <div class={PAIR}>
        <TimeSpent page={page} />
        <HowLong page={page} />
      </div>
      <Advisor advice={page.advice} />
      <Questions page={page} />
    </>
  );
}
