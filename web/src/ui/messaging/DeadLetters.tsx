/**
 * The Dead letters tab: every queue that catches failures, the fullest first, beside the picked one: how much of their
 * keeping time its messages have used, where they failed and whose logs say why, and the command that moves them back
 * once the cause is fixed. The queue picked is in the address (queue=).
 */

import { ScrollText } from "lucide-preact";
import type { DeadLetterRow, MessagingPage } from "../../api/messaging";
import { Commands } from "../../blocks/Findings";
import type { DayWindow } from "../../lib/dayWindow";
import { deadLettersPage, durationWords, lifeUsed, QUEUE_KIND, thingPage } from "../../lib/messagingPage";
import { ERRORS_TAB, functionPage } from "../../lib/pages";
import { PANEL, PANEL_HEAD } from "../apigateway/TabParts";
import { FACTS, FindingBox, Pill } from "../athena/parts";
import { Icon } from "../Icon";
import { B_NOTE, OV_ENTER, QUIET } from "../look";
import { CAUSE } from "../overview/causeLook";
import { BUTTON, GROUP, GROW_RIGHT, VerdictPanel, whole } from "../overview/Parts";

const LAYOUT = "tw:grid tw:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] tw:gap-4.5 tw:items-start";
const PERCENT = 100;

function holdsWords(row: DeadLetterRow): string {
  return row.messages ? `${whole(row.messages)} message${row.messages === 1 ? "" : "s"}` : "empty";
}

function QueueLine({ row, isOn, onPick }: { row: DeadLetterRow; isOn: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      class={`aa-mx-dead-line tw:grid-cols-[minmax(0,1fr)_auto] ${CAUSE}${isOn ? " aa-on" : ""}`}
      aria-pressed={isOn}
      onClick={onPick}
    >
      <span class="tw:min-w-0">
        <b class="tw:font-mono tw:text-[.84rem] tw:font-semibold">{row.name}</b>
        <span class="tw:block tw:text-muted tw:text-[.78rem] tw:mt-0.5">{`from ${row.catches.join(", ") || "nothing yet"}`}</span>
      </span>
      <Pill label={holdsWords(row)} tone={row.messages ? "bad" : "ok"} />
    </button>
  );
}

/** How far the oldest message is through its keeping time, from sent to deleted. */
function Life({ row }: { row: DeadLetterRow }) {
  if (!row.messages || row.oldest_s === null || row.left_s === null) return null;
  return (
    <div class="aa-mx-life tw:mb-4">
      <div class="tw:h-2.5 tw:rounded-[5px] tw:bg-paper-2 tw:overflow-hidden" aria-hidden="true">
        <i
          class={`tw:block tw:h-full tw:bg-bad ${GROW_RIGHT}`}
          style={{ width: `${lifeUsed(row.oldest_s, row.kept_s) * PERCENT}%` }}
        />
      </div>
      <p class="tw:flex tw:justify-between tw:mt-1.5 tw:mb-0 tw:text-[.78rem] tw:text-muted">
        <span>{`the oldest was first sent ${durationWords(row.oldest_s)} ago`}</span>
        <b class="tw:text-bad tw:font-semibold">{`deleted in ${durationWords(row.left_s)}`}</b>
      </p>
    </div>
  );
}

/** What to do with what's there: read why it failed, fix that, then move it back. */
function WhatToDo({ row }: { row: DeadLetterRow }) {
  if (!row.messages) return null;
  return (
    <>
      <h3 class={GROUP}>First, why they failed</h3>
      {row.failed_in.length ? (
        <p class="tw:flex tw:flex-wrap tw:gap-2 tw:mt-0 tw:mb-4">
          {row.failed_in.map((name) => (
            <a key={name} class={BUTTON} href={functionPage(name, ERRORS_TAB)}>
              <Icon of={ScrollText} size={14} />
              {`See ${name}'s errors`}
            </a>
          ))}
        </p>
      ) : (
        <p class={`${QUIET} tw:mt-0 tw:mb-4`}>
          No Lambda function reads the queues they came from: look in the logs of whatever does.
        </p>
      )}
      <h3 class={GROUP}>Then move them back</h3>
      <Commands actions={[{ call: row.move_back, cli: true }]} />
    </>
  );
}

function QueueDetail({ row, days }: { row: DeadLetterRow; days: DayWindow }) {
  const setup = row.findings.slice(row.messages ? 1 : 0);
  return (
    <section class={`${PANEL} aa-mx-dead-detail`} aria-label={row.name}>
      <div class={PANEL_HEAD}>
        <h2 class="tw:font-mono">{row.name}</h2>
        <a href={thingPage(QUEUE_KIND, row.name, days)}>Open the queue</a>
      </div>
      <Life row={row} />
      <WhatToDo row={row} />
      <dl class={`${FACTS} tw:mt-4`}>
        <dt>Holds</dt>
        <dd>{holdsWords(row)}</dd>
        <dt>Keeps them</dt>
        <dd>{`${durationWords(row.kept_s)} from when they were first sent`}</dd>
        <dt>Catches</dt>
        <dd>
          {row.catches.length
            ? row.catches.map((source) => (
                <span key={source} class="tw:block tw:font-mono tw:text-[.78rem]">
                  {source}
                </span>
              ))
            : "nothing yet"}
        </dd>
      </dl>
      {setup.length ? (
        <div class="tw:flex tw:flex-col tw:gap-2 tw:mt-4">
          {setup.map((finding) => (
            <FindingBox key={finding.message} finding={finding} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** The Dead letters tab; `args` are the address's, which pick the queue. */
export function DeadLetters({ page, args }: { page: MessagingPage; args: Record<string, string> }) {
  const rows = page.dead_letters;
  const picked = rows.find((row) => row.name === args.queue) ?? rows[0];
  const verdict = page.lists.verdicts.dead_letters;
  if (!picked) return verdict ? <VerdictPanel verdict={verdict} links={[]} /> : null;
  return (
    <>
      {verdict ? <VerdictPanel verdict={verdict} links={[]} /> : null}
      <div class={`${LAYOUT} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
        <section class={PANEL} aria-label="Every dead-letter queue">
          <div class={PANEL_HEAD}>
            <h2>Every dead-letter queue</h2>
            <span>the fullest first</span>
          </div>
          {rows.map((row) => (
            <QueueLine
              key={row.name}
              row={row}
              isOn={row.name === picked.name}
              onPick={() => location.replace(deadLettersPage(row.name, page))}
            />
          ))}
        </section>
        <QueueDetail key={picked.name} row={picked} days={page} />
      </div>
      <p class={`${B_NOTE} aa-b-info`}>
        The messages themselves are never shown: reading one hides it from its readers and counts as a try, so even a
        look changes what happens to it.
      </p>
    </>
  );
}
