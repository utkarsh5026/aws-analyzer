/**
 * The messaging Overview's side column, what supports the fixes at a glance: each dead-letter queue with how much of
 * its keeping time its oldest message has used (and the command that moves them back), the queues with messages
 * waiting as bars, and where the money goes, as one bar of its parts and a sentence naming the dearest.
 */

import { Fragment } from "preact";
import type { DeadLetterRow, MessagingPage, WaitingRow } from "../../api/messaging";
import { Commands } from "../../blocks/Findings";
import { type DayWindow, lastDays } from "../../lib/dayWindow";
import { monthlyMoney } from "../../lib/functionList";
import { deadLettersPage, durationWords, lifeUsed, QUEUE_KIND, thingPage } from "../../lib/messagingPage";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { COST_BAR, COST_ROWS, GROW_RIGHT, partColour } from "../overview/Parts";

const SIDE_NOTE = "tw:mt-2 tw:mb-0 tw:text-muted tw:text-[.78rem] tw:leading-normal";
const BAR_TRACK = "tw:h-2 tw:rounded-[3px] tw:bg-paper-2 tw:overflow-hidden";
const BAR = [
  "tw:block tw:h-full tw:bg-[color-mix(in_srgb,var(--accent)_70%,var(--surface))] tw:[&.aa-tone-bad]:bg-bad",
  "tw:[&.aa-tone-warn]:bg-warn",
].join(" ");
const PERCENT = 100;

function share(part: number, whole: number): string {
  return `${whole ? (part / whole) * PERCENT : 0}%`;
}

function catchesWords(row: DeadLetterRow): string {
  return `kept ${durationWords(row.kept_s)} · catches ${row.catches.join(", ") || "nothing yet"}`;
}

function DeadRow({ row, days }: { row: DeadLetterRow; days: DayWindow }) {
  const isHolding = row.messages > 0;
  return (
    <li class="aa-mx-dlq tw:py-2 tw:[&+&]:border-t tw:[&+&]:border-line">
      <div class="tw:flex tw:justify-between tw:gap-2 tw:text-[.84rem]">
        <a class="tw:font-mono tw:font-medium" href={deadLettersPage(row.name, days)}>
          {row.name}
        </a>
        <span class={isHolding ? "tw:text-bad tw:font-semibold" : "tw:text-ok"}>
          {isHolding ? row.messages.toLocaleString("en-US") : "empty"}
        </span>
      </div>
      {isHolding ? (
        <div class="tw:relative tw:h-1.5 tw:mt-2 tw:rounded-[3px] tw:bg-paper-2" aria-hidden="true">
          <i
            class={`tw:absolute tw:inset-y-0 tw:left-0 tw:rounded-[3px] tw:bg-bad ${GROW_RIGHT}`}
            style={{ width: share(lifeUsed(row.oldest_s, row.kept_s), 1) }}
          />
        </div>
      ) : null}
      {row.left_s !== null && isHolding ? (
        <p class="tw:mt-1.5 tw:mb-0 tw:text-bad tw:text-[.78rem]">
          {`The oldest is deleted in ${durationWords(row.left_s)}.`}
        </p>
      ) : null}
      <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.76rem]">{catchesWords(row)}</p>
    </li>
  );
}

function DeadLetters({ rows, days }: { rows: DeadLetterRow[]; days: DayWindow }) {
  const holding = rows.find((row) => row.messages > 0);
  return (
    <section class={`${OV_PANEL} aa-mx-dead ${OV_ENTER}`} style={{ "--aa-step": 6 }} aria-label="Dead letters">
      <div class={OV_PANEL_HEAD}>
        <h2>Dead letters</h2>
        <span>{`${rows.length} queue${rows.length === 1 ? "" : "s"}`}</span>
      </div>
      {rows.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {rows.map((row) => (
            <DeadRow key={row.name} row={row} days={days} />
          ))}
        </ul>
      ) : (
        <p class={QUIET}>
          No queue here has a dead-letter queue, so a message that keeps failing is retried until it expires.
        </p>
      )}
      {holding ? (
        <>
          <p class={SIDE_NOTE}>{`Once the cause is fixed, this moves ${holding.name}'s messages back:`}</p>
          <Commands actions={[{ call: holding.move_back, cli: true }]} />
        </>
      ) : null}
    </section>
  );
}

function waitingTone(row: WaitingRow): string {
  if (row.is_dlq) return " aa-tone-bad";
  return row.has_reader ? "" : " aa-tone-warn";
}

function WaitingBar({ row, most, days }: { row: WaitingRow; most: number; days: DayWindow }) {
  return (
    <>
      <dt class="tw:font-mono tw:text-[.76rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
        <a href={thingPage(QUEUE_KIND, row.name, days)}>{row.name}</a>
      </dt>
      <dd class={`${BAR_TRACK} tw:m-0`} aria-hidden="true">
        <i class={`${BAR}${waitingTone(row)} ${GROW_RIGHT}`} style={{ width: share(row.waiting, most) }} />
      </dd>
      <dd class="tw:m-0 tw:text-right tw:text-[.8rem] tw:[font-variant-numeric:tabular-nums]">
        {row.waiting.toLocaleString("en-US")}
      </dd>
    </>
  );
}

function unreadNote(rows: WaitingRow[]): string {
  const unread = rows.find((row) => !row.has_reader && !row.is_dlq);
  if (!unread) return "";
  const waited = unread.oldest_s === null ? "" : `: its oldest message has waited ${durationWords(unread.oldest_s)}`;
  return `${unread.name} has nothing reading it${waited}.`;
}

function Waiting({ rows, days }: { rows: WaitingRow[]; days: DayWindow }) {
  const total = rows.reduce((sum, row) => sum + row.waiting, 0);
  const most = Math.max(1, ...rows.map((row) => row.waiting));
  const note = unreadNote(rows);
  return (
    <section class={`${OV_PANEL} aa-mx-waiting ${OV_ENTER}`} style={{ "--aa-step": 7 }} aria-label="Waiting now">
      <div class={OV_PANEL_HEAD}>
        <h2>Waiting now</h2>
        <span>{`${total.toLocaleString("en-US")} message${total === 1 ? "" : "s"}`}</span>
      </div>
      {rows.length ? (
        <dl class="tw:grid tw:grid-cols-[110px_1fr_44px] tw:gap-x-2 tw:gap-y-2 tw:items-center tw:m-0">
          {rows.map((row) => (
            <WaitingBar key={row.name} row={row} most={most} days={days} />
          ))}
        </dl>
      ) : (
        <p class={QUIET}>Every queue is empty right now.</p>
      )}
      {note ? <p class={SIDE_NOTE}>{note}</p> : null}
    </section>
  );
}

function costLead(page: MessagingPage): string {
  const [dearest] = page.cost;
  if (!dearest || !page.monthly) return "";
  const percent = Math.round((dearest.monthly / page.monthly) * PERCENT);
  return `${dearest.label} is ${percent}% of it. At us-east-1 list prices, from ${lastDays(page)}.`;
}

function Cost({ page }: { page: MessagingPage }) {
  if (page.monthly === null) return null;
  return (
    <section class={`${OV_PANEL} aa-mx-cost ${OV_ENTER}`} style={{ "--aa-step": 8 }} aria-label="Cost">
      <div class={OV_PANEL_HEAD}>
        <h2>{`${monthlyMoney(page.monthly)} a month`}</h2>
        <span>estimate</span>
      </div>
      <div class={`${COST_BAR} ${GROW_RIGHT}`} aria-hidden="true">
        {page.cost.map((part, index) => (
          <i
            key={part.label}
            style={{ width: share(part.monthly, page.monthly ?? 0), background: partColour(index) }}
          />
        ))}
      </div>
      <dl class={COST_ROWS}>
        {page.cost.map((part, index) => (
          <Fragment key={part.label}>
            <i style={{ background: partColour(index) }} />
            <dt class="tw:font-mono tw:text-[.8rem]">{part.label}</dt>
            <dd>{monthlyMoney(part.monthly)}</dd>
          </Fragment>
        ))}
      </dl>
      <p class={SIDE_NOTE}>{costLead(page)}</p>
    </section>
  );
}

/** The side column: dead letters, what waits, and what it costs. */
export function OverviewSide({ page }: { page: MessagingPage }) {
  return (
    <aside class="aa-mx-side tw:sticky tw:top-4 tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <DeadLetters rows={page.dead_letters} days={page} />
      <Waiting rows={page.waiting} days={page} />
      <Cost page={page} />
    </aside>
  );
}
