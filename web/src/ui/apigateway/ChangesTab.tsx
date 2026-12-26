/**
 * An API's What changed tab: "it worked before". Nim says what changed right before errors began; server errors a day
 * have each deployment and function change flagged on its day, listed under them; then the edits made but not deployed,
 * route by route, with the command that deploys them, and how another stage's routes differ from this one's.
 */

import { Rocket, SquareFunction } from "lucide-preact";
import type { ChangeEvent, ChangesPage, RouteChange } from "../../api/apiChecks";
import { changeDays, checksAddress, daysBack, errorJump } from "../../lib/apiChecks";
import { CHANGES_TAB, DEFAULT_DAYS, daysOf } from "../../lib/apiPage";
import { apiTabPage } from "../../lib/apiTabs";
import { asksOf } from "../../lib/nimAnswers";
import { pageRoute } from "../../lib/route";
import { type TimeWindow, windowFromArgs } from "../../lib/timeWindow";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { RateChart, RateLegend } from "../lambda/OverviewCharts";
import { GHOST, OV_ENTER, PILL, QUIET, SEG } from "../look";
import { Nothing } from "../nim/Said";
import { VerdictPanel } from "../overview/Parts";
import { TimePicker } from "../TimePicker";
import { useRead } from "../useRead";
import { MONO, PANEL, PANEL_HEAD, ReadAgain, type TabPlace, TabState, Unread, useReadings } from "./TabParts";

const EVENT = [
  "aa-change-event tw:grid tw:grid-cols-[28px_minmax(0,1fr)_auto] tw:gap-3 tw:items-start tw:py-2.5 tw:px-2 tw:-mx-2",
  "tw:border-t tw:border-line tw:first:border-t-0 tw:[&.aa-suspect]:bg-bad-soft tw:[&.aa-suspect]:rounded-lg",
  "tw:[&.aa-suspect]:border-transparent",
].join(" ");
const KIND_TONES: Record<string, string> = { added: "tw:text-ok!", removed: "tw:text-bad!", changed: "tw:text-warn!" };

function whenWords(iso: string): string {
  const when = new Date(iso);
  return when.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function DaysChart({ page }: { page: ChangesPage }) {
  if (!page.daily.some((day) => day.calls > 0)) return null;
  const days = changeDays(page.daily, page.events);
  const isFailing = page.daily.some((day) => day.errors > 0);
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Server errors and what changed">
      <div class={PANEL_HEAD}>
        <h2>{isFailing ? "Server errors, % of calls a day, and what changed" : "Calls a day, and what changed"}</h2>
        <span>{`the last ${page.days} days`}</span>
      </div>
      <RateChart page={{ change: errorJump(page.daily, page.began) }} days={days} />
      <RateLegend
        failing={isFailing}
        failed="5xx, % of calls"
        source="UTC days, from CloudWatch · point at a day for its numbers"
      />
    </section>
  );
}

function EventRow({ event }: { event: ChangeEvent }) {
  return (
    <li class={`${EVENT}${event.is_suspect ? " aa-suspect" : ""}`}>
      <span class={event.is_suspect ? "tw:text-bad" : "tw:text-muted"}>
        <Icon of={event.function ? SquareFunction : Rocket} size={18} />
      </span>
      <div class="tw:min-w-0">
        <b class="tw:font-semibold">{event.title}</b>
        {event.is_suspect ? <span class="tw:text-bad tw:text-[.8rem] tw:ml-2">errors began right after</span> : null}
        <p class="tw:mt-0.5 tw:mb-0 tw:text-muted tw:text-[.86rem]">{event.detail}</p>
        {event.function ? (
          <a class={`${GHOST} tw:mt-1.5`} href={pageRoute("lambda_functions", "function", event.function)}>
            {`Open ${event.function}`}
          </a>
        ) : null}
      </div>
      <time class="tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap" dateTime={event.when}>
        {whenWords(event.when)}
      </time>
    </li>
  );
}

function Events({ page }: { page: ChangesPage }) {
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="What changed">
      <div class={PANEL_HEAD}>
        <h2>What changed</h2>
        <span>newest first</span>
      </div>
      {page.events.length ? (
        <ul class="tw:m-0 tw:p-0 tw:list-none">
          {[...page.events].reverse().map((event) => (
            <EventRow key={`${event.when}${event.title}`} event={event} />
          ))}
        </ul>
      ) : (
        <Nothing mood="napping">{`Nothing was deployed, and no function behind it changed, in ${page.days} days.`}</Nothing>
      )}
    </section>
  );
}

function RouteChanges({ changes }: { changes: RouteChange[] }) {
  return (
    <ul class="tw:m-0 tw:p-0 tw:list-none">
      {changes.map((change) => (
        <li
          key={`${change.kind}${change.route}`}
          class="aa-change-route tw:py-2.5 tw:border-t tw:border-line tw:first:border-t-0"
        >
          <span class={`${PILL} ${KIND_TONES[change.kind] ?? ""}`}>{change.kind}</span>{" "}
          <b class={`${MONO} tw:font-semibold`}>{change.route}</b>
          <p class="tw:mt-1 tw:mb-0 tw:text-[.88rem] tw:text-muted">{change.means}</p>
          {change.fields.map((field) => (
            <p key={field.name} class="tw:mt-1 tw:mb-0 tw:text-[.84rem]">
              {`${field.name}: `}
              <del class="tw:text-bad">{field.before || "none"}</del>
              {" to "}
              <ins class="tw:text-ok tw:no-underline tw:font-medium">{field.after || "none"}</ins>
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

function Waiting({ page }: { page: ChangesPage }) {
  const stage = page.api.stage;
  if (page.is_always_live) {
    return (
      <Nothing mood="napping">{`${stage} serves every edit as soon as it's saved, so none can be waiting.`}</Nothing>
    );
  }
  if (!page.knows_waiting)
    return <Nothing mood="puzzled">{`I couldn't read what ${stage} serves, so I can't compare.`}</Nothing>;
  if (!page.waiting.length) return <Nothing mood="napping">{`Everything in the API is on ${stage}.`}</Nothing>;
  return (
    <>
      <RouteChanges changes={page.waiting} />
      <p class={`${QUIET} tw:mt-3 tw:mb-2`}>{`This puts all of them on ${stage} at once:`}</p>
      <CodeCard code={page.deploy} />
    </>
  );
}

function OtherStage({ page }: { page: ChangesPage }) {
  if (page.differs.length) return <RouteChanges changes={page.differs} />;
  return <Nothing mood="napping">{`${page.other}'s routes are the same as ${page.api.stage}'s.`}</Nothing>;
}

/** The edits waiting, or how another stage differs, picked over the list. */
function Compared({ page, place }: { page: ChangesPage; place: TabPlace }) {
  const others = page.api.stages.filter((stage) => stage !== page.api.stage);
  const choices = [
    { key: "", label: "Not deployed yet" },
    ...others.map((key) => ({ key, label: `Compare with ${key}` })),
  ];
  const pick = (other: string) => {
    location.hash = apiTabPage(place.name, CHANGES_TAB, place.stage, { ...keptDays(page.days), other });
  };
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 3 }} aria-label="Edits and stages">
      <div class={PANEL_HEAD}>
        <h2>{page.other ? `${page.other}, against ${page.api.stage}` : "Edited, not deployed"}</h2>
        <fieldset class={SEG} aria-label="Compare">
          {choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              class={choice.key === page.other ? "aa-on" : ""}
              aria-pressed={choice.key === page.other}
              onClick={() => pick(choice.key)}
            >
              {choice.label}
            </button>
          ))}
        </fieldset>
      </div>
      {page.other ? <OtherStage page={page} /> : <Waiting page={page} />}
    </section>
  );
}

function keptDays(days: number): Record<string, string> {
  return days === DEFAULT_DAYS ? {} : { days: String(days) };
}

/** How far back it looks, picked with the TimePicker: whole days up to today, so what's picked reads from its start. */
function Days({ days, place }: { days: number; place: TabPlace }) {
  const now = new Date();
  const value = windowFromArgs({ since: `${days}d` }, now, `${DEFAULT_DAYS}d`, { allowDays: false });
  const pick = (picked: TimeWindow) => {
    const options = { ...keptDays(daysBack(picked, now)), other: place.args.other ?? "" };
    location.hash = apiTabPage(place.name, CHANGES_TAB, place.stage, options);
  };
  return <TimePicker id="aa-ag-changes-time" value={value} onPick={pick} />;
}

function links(page: ChangesPage) {
  const suspect = page.events.find((event) => event.is_suspect && event.function);
  if (!suspect) return [];
  const href = pageRoute("lambda_functions", "function", suspect.function);
  return [{ label: `Open ${suspect.function}`, href, isPrimary: true }];
}

export function ChangesTab({ place }: { place: TabPlace }) {
  const [readings, again] = useReadings();
  const days = daysOf(place.args);
  const options = { stage: place.stage, other: place.args.other ?? "", days: String(days) };
  const read = useRead<ChangesPage>(
    checksAddress(CHANGES_TAB, place.name, readings ? { ...options, refresh: "true", n: String(readings) } : options),
  );
  const page = read.data;
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-2">
        <Days days={days} place={place} />
        <span class="tw:ml-auto" />
        <ReadAgain reading={read.reading} onRead={again} />
      </div>
      <TabState name={place.name} read={read} what="what changed" />
      {page ? (
        <>
          <VerdictPanel verdict={page.verdict} links={links(page)} asks={asksOf(page.answers)} />
          <DaysChart page={page} />
          <div class="tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-4.5 tw:items-start">
            <Events page={page} />
            <Compared page={page} place={place} />
          </div>
          <Unread errors={page.errors} />
        </>
      ) : null}
    </>
  );
}
