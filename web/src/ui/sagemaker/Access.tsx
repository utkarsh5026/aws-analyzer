/**
 * SageMaker's Who got in tab: who opened, started or stopped a notebook, and who tried and was refused, as a line per
 * person with a dot each time, the latest events, and the command that says what else someone did in the account. From
 * CloudTrail's event history.
 */

import type { AccessLane, AccessMoment, AccessPage } from "../../api/sagemaker";
import { changedAgo } from "../../lib/ago";
import { lastDays } from "../../lib/dayWindow";
import {
  laneWords,
  latestMoments,
  type MomentKind,
  momentKind,
  placeBetween,
  timeTicks,
} from "../../lib/sagemakerPage";
import { Command } from "../apigateway/TabParts";
import { Pill } from "../athena/parts";
import { QUIET } from "../look";
import { Counted, VerdictPanel, whole } from "../overview/Parts";
import { Figure, NAME, Notes, Panel, SMALL, Strip, TABLE, TWO } from "./parts";

const TICKS = 5;
const MOST_EVENTS = 12;
const LANE = "aa-sm-lane tw:grid tw:grid-cols-[260px_minmax(0,1fr)] tw:gap-4 tw:items-center tw:py-2";
const DOTS: Record<MomentKind, string> = {
  opened: "tw:bg-accent",
  switched: "tw:bg-muted",
  refused: "tw:bg-bad",
  root: "tw:bg-warn",
};
const LEGEND: [MomentKind, string][] = [
  ["opened", "opened a notebook"],
  ["switched", "started or stopped one"],
  ["refused", "refused"],
  ["root", "the root user"],
];

function momentWords(moment: AccessMoment): string {
  const did = moment.refused ? `refused (${moment.refused})` : moment.action;
  const place = moment.notebook ? ` ${moment.notebook}` : "";
  return `${new Date(moment.when).toISOString().slice(0, 16).replace("T", " ")} UTC: ${did}${place} from ${moment.ip}`;
}

function Lane({ lane, page }: { lane: AccessLane; page: AccessPage }) {
  return (
    <div class={LANE}>
      <span class="tw:min-w-0">
        <b class={NAME}>{lane.who}</b>
        <small class={SMALL}>{laneWords(lane)}</small>
      </span>
      <span class="tw:relative tw:block tw:h-4 tw:mx-1.5">
        <i class="tw:absolute tw:inset-x-0 tw:top-1/2 tw:h-px tw:bg-line" />
        {lane.moments.map((moment) => (
          <i
            key={`${moment.when}-${moment.action}-${moment.ip}`}
            title={momentWords(moment)}
            class={`tw:absolute tw:top-1/2 tw:w-3 tw:h-3 tw:rounded-full tw:border-2 tw:border-surface tw:-translate-1/2 ${DOTS[momentKind(moment)]}`}
            style={{ left: `${placeBetween(moment.when, page.since, page.until)}%` }}
          />
        ))}
      </span>
    </div>
  );
}

function Axis({ page }: { page: AccessPage }) {
  return (
    <div class="tw:relative tw:h-4.5 tw:mt-1 tw:ml-[282px] tw:mr-1.5 tw:text-[.74rem] tw:text-muted" aria-hidden="true">
      {timeTicks(page.since, page.until, TICKS).map((tick, index) => (
        <span
          key={tick.at}
          class="tw:absolute tw:whitespace-nowrap"
          style={{ left: `${tick.at}%`, translate: index === 0 ? "0" : index === TICKS - 1 ? "-100%" : "-50%" }}
        >
          {tick.label}
        </span>
      ))}
    </div>
  );
}

function Legend() {
  return (
    <div class="tw:flex tw:flex-wrap tw:gap-4 tw:mt-2.5 tw:text-[.78rem] tw:text-muted">
      {LEGEND.map(([kind, label]) => (
        <span key={kind} class="tw:inline-flex tw:items-center tw:gap-1.5">
          <i class={`tw:w-2.5 tw:h-2.5 tw:rounded-full ${DOTS[kind]}`} />
          {label}
        </span>
      ))}
    </div>
  );
}

function Latest({ page }: { page: AccessPage }) {
  const moments = latestMoments(page.lanes, MOST_EVENTS);
  return (
    <Panel title="The last few" note="newest first" step={3}>
      <table class={TABLE}>
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Did</th>
            <th>Notebook</th>
            <th>From</th>
          </tr>
        </thead>
        <tbody>
          {moments.map((moment) => (
            <tr key={`${moment.when}-${moment.who}-${moment.action}`}>
              <td class="tw:whitespace-nowrap" title={momentWords(moment)}>
                {changedAgo(moment.when)}
              </td>
              <td class="tw:font-mono tw:text-[.78rem]">{moment.who}</td>
              <td>{moment.refused ? <Pill label="Refused" tone="bad" /> : moment.action}</td>
              <td class="tw:font-mono tw:text-[.78rem]">{moment.notebook || "—"}</td>
              <td class="tw:font-mono tw:text-[.78rem]">{moment.ip || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function Numbers({ page }: { page: AccessPage }) {
  const { totals } = page;
  if (!totals) return null;
  return (
    <Strip>
      <Figure label="Sign-ins" about={`in ${lastDays({ days: page.asked_days, until: page.last_day })}`}>
        <Counted value={totals.sign_ins} format={whole} />
      </Figure>
      <Figure label="People" about="who got in">
        <Counted value={totals.people} format={whole} />
      </Figure>
      <Figure label="Refused" tone={totals.refused ? "bad" : ""} about={totals.refused_who || "nobody"}>
        <Counted value={totals.refused} format={whole} />
      </Figure>
      <Figure
        label="Root user"
        tone={totals.root ? "warn" : ""}
        about={totals.root_last ? `last ${changedAgo(totals.root_last)}` : "never used"}
      >
        <Counted value={totals.root} format={whole} />
      </Figure>
      <Figure
        label="Addresses"
        about={totals.addresses_once ? `${totals.addresses_once} seen only once` : "all seen more than once"}
      >
        <Counted value={totals.addresses} format={whole} />
      </Figure>
    </Strip>
  );
}

export function Access({ page }: { page: AccessPage }) {
  return (
    <>
      <VerdictPanel verdict={page.verdict} links={[]} />
      <Notes notes={page.notes} />
      {page.lanes.length ? (
        <>
          <Numbers page={page} />
          <Panel title="Who, and when" note="each dot is one time · from CloudTrail">
            {page.lanes.map((lane) => (
              <Lane key={lane.who} lane={lane} page={page} />
            ))}
            <Axis page={page} />
            <Legend />
          </Panel>
          {page.cut_short ? (
            <p class={QUIET}>
              {`The read stopped at the newest ${whole(page.limit)} events, so earlier ones in these days may be missing.`}
            </p>
          ) : null}
          <div class={TWO}>
            <Latest page={page} />
            {page.lookup ? (
              <Panel title="Don't know who that is?" step={4}>
                <p class="tw:mt-0 tw:mb-2 tw:text-[.88rem]">{`See what else ${page.lookup_who} did in the account:`}</p>
                <Command text={page.lookup} />
              </Panel>
            ) : null}
          </div>
        </>
      ) : null}
    </>
  );
}
