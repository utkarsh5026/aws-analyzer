/**
 * An API's Check-up tab: every route at every check, from its settings, before anyone calls it. A cell opens what Nim
 * has to say about it, with the command that fixes it. "Call the safe ones" sends one call to each route that only reads
 * and needs nothing filled in, without a sign-in: an open one should answer, a guarded one should refuse.
 */

import type { LucideIcon } from "lucide-preact";
import { Check, CircleHelp, Minus, Play, TriangleAlert, X } from "lucide-preact";
import { useState } from "preact/hooks";
import type { CheckColumn, CheckedRoute, CheckupPage, RouteCheck, SafeTests } from "../../api/apiChecks";
import { api } from "../../api/client";
import { calledWords, cellArg, checksAddress, moodAtGate, openedCell } from "../../lib/apiChecks";
import { CHECKUP_TAB, TEST_TAB } from "../../lib/apiPage";
import { apiTabPage } from "../../lib/apiTabs";
import type { Mood } from "../../lib/nim";
import { asksOf } from "../../lib/nimAnswers";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { GHOST, OV_ENTER, QUIET } from "../look";
import { Nothing, SmallTrouble } from "../nim/Said";
import { BUTTON, VerdictPanel } from "../overview/Parts";
import { useRead } from "../useRead";
import { NimNote } from "./NimNote";
import { MONO, PANEL, PANEL_HEAD, Passing, ReadAgain, type TabPlace, TabState, Unread, useReadings } from "./TabParts";

/** The column the safe calls' answers come in, once they've been made. */
const CALLED: CheckColumn = { key: "called", name: "Called just now", asks: "What did it answer, called for real?" };

const STATES: Record<string, { icon: LucideIcon; colour: string }> = {
  ok: { icon: Check, colour: "tw:text-ok" },
  bad: { icon: X, colour: "tw:text-bad" },
  warn: { icon: TriangleAlert, colour: "tw:text-warn" },
  unknown: { icon: CircleHelp, colour: "tw:text-muted" },
};
const NOT_ASKED = { icon: Minus, colour: "tw:text-muted" };
const TABLE = [
  "aa-checkup tw:w-full tw:border-collapse tw:text-[.84rem] tw:[&_th]:text-left tw:[&_th]:font-medium",
  "tw:[&_thead_th]:text-muted tw:[&_thead_th]:text-[.78rem] tw:[&_thead_th]:pb-2 tw:[&_thead_th]:px-2",
  "tw:[&_tbody_tr]:border-t tw:[&_tbody_tr]:border-line tw:[&_td]:p-1",
].join(" ");
const CELL = [
  "aa-checkup-cell tw:flex tw:items-start tw:gap-1.5 tw:w-full tw:py-1.5 tw:px-1.5 tw:border tw:border-transparent",
  "tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:text-[.82rem] tw:leading-snug tw:cursor-pointer",
  "tw:hover:bg-paper tw:aria-pressed:border-accent tw:aria-pressed:bg-accent-soft",
  "tw:[&.aa-bad]:bg-bad-soft tw:[&.aa-bad]:text-bad tw:[&.aa-warn]:bg-warn-soft tw:[&_svg]:flex-none tw:[&_svg]:mt-0.5",
].join(" ");

function Cell({ check, isPicked, onPick }: { check: RouteCheck; isPicked: boolean; onPick: () => void }) {
  const look = STATES[check.state] ?? NOT_ASKED;
  const isLoud = check.state === "bad" || check.state === "warn";
  return (
    <button
      type="button"
      class={`${CELL}${isLoud ? ` aa-${check.state}` : ""}`}
      aria-pressed={isPicked}
      onClick={onPick}
    >
      <span class={look.colour}>
        <Icon of={look.icon} size={14} />
      </span>
      {check.words}
    </button>
  );
}

interface Calling {
  tests: Map<string, RouteCheck>;
  calling: boolean;
  error: string;
  call: () => void;
}

function useCalls(place: TabPlace, stage: string): Calling {
  const [tests, setTests] = useState(new Map<string, RouteCheck>());
  const [calling, setCalling] = useState(false);
  const [error, setError] = useState("");
  const call = async () => {
    setCalling(true);
    setError("");
    try {
      const made = await api<SafeTests>(checksAddress(CHECKUP_TAB, place.name), { stage });
      setTests(new Map(made.tests.map((test) => [test.route, { ...test.check, column: CALLED.key }])));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setCalling(false);
    }
  };
  return { tests, calling, error, call };
}

/** The routes with the answers of the calls made as a check of their own. */
function withCalls(routes: CheckedRoute[], tests: Map<string, RouteCheck>): CheckedRoute[] {
  if (!tests.size) return routes;
  const quiet = { column: CALLED.key, state: "", words: "not called", about: "", command: "" };
  const why = "I only call routes that read and have nothing to fill in. The Test tab calls one with your values.";
  return routes.map((route) => ({
    ...route,
    checks: [...route.checks, tests.get(route.route) ?? { ...quiet, about: why }],
  }));
}

function CallSafe({ page, calls }: { page: CheckupPage; calls: Calling }) {
  const count = page.can_test.length;
  if (!count) return <span>no route can be called without values</span>;
  const words = `Call the ${count} safe route${count === 1 ? "" : "s"}`;
  return (
    <button
      type="button"
      class={`${BUTTON} tw:cursor-pointer tw:disabled:opacity-50`}
      disabled={calls.calling}
      title={`Sends one GET to each, without a sign-in: ${page.can_test.join(", ")}`}
      onClick={calls.call}
    >
      <Icon of={Play} size={13} />
      {calls.calling ? "Calling them…" : words}
    </button>
  );
}

const CHECK_MOODS: Record<string, Mood> = { ok: "cheering", "": "" };

/** What Nim says of the cell picked: what it found, what to do, and where to try the route. */
function Explained(props: { route: CheckedRoute; check: RouteCheck; column: CheckColumn; place: TabPlace }) {
  const { route, check, column, place } = props;
  return (
    <NimNote key={`${route.route}${check.column}`} mood={CHECK_MOODS[check.state] ?? moodAtGate(check.state)}>
      <p class={`${QUIET} tw:mt-0 tw:mb-1`}>
        <span class={MONO}>{route.route}</span>
        {` · ${column.asks}`}
      </p>
      <b class="tw:font-semibold">{check.words}</b>
      {check.about ? <p class="tw:mt-0.5 tw:mb-0">{check.about}</p> : null}
      {check.command ? (
        <div class="tw:mt-2.5">
          <CodeCard code={check.command} />
        </div>
      ) : null}
      <a class={`${GHOST} tw:mt-2.5`} href={apiTabPage(place.name, TEST_TAB, place.stage, { route: route.route })}>
        Test this route
      </a>
    </NimNote>
  );
}

function Matrix({ page, place, calls }: { page: CheckupPage; place: TabPlace; calls: Calling }) {
  const routes = withCalls(page.routes, calls.tests);
  const columns = calls.tests.size ? [...page.columns, CALLED] : page.columns;
  const open = openedCell(routes, place.args.cell ?? "");
  const pick = (route: string, column: string) => {
    location.hash = apiTabPage(place.name, CHECKUP_TAB, place.stage, { cell: cellArg(route, column) });
  };
  const route = routes.find((each) => each.route === open?.route);
  const check = route?.checks.find((each) => each.column === open?.column);
  const column = columns.find((each) => each.key === open?.column);
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Every route at every check">
      <div class={`${PANEL_HEAD} tw:items-center!`}>
        <h2>Every route at every check</h2>
        <CallSafe page={page} calls={calls} />
      </div>
      {calls.error ? <SmallTrouble class="tw:mt-0">{calls.error}</SmallTrouble> : null}
      {route && check && column ? <Explained route={route} check={check} column={column} place={place} /> : null}
      <table class={`${TABLE} tw:mt-4`}>
        <thead>
          <tr>
            <th scope="col">Route</th>
            {columns.map((each) => (
              <th key={each.key} scope="col" title={each.asks}>
                {each.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {routes.map((each) => (
            <tr key={each.route}>
              <th scope="row" class="tw:pr-3 tw:pl-2">
                <span class={`${MONO} tw:block tw:wrap-anywhere`}>{each.route}</span>
                <small class="tw:text-muted">{each.function}</small>
              </th>
              {each.checks.map((cell) => (
                <td key={cell.column}>
                  <Cell
                    check={cell}
                    isPicked={open?.route === each.route && open.column === cell.column}
                    onPick={() => pick(each.route, cell.column)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Body({ page, place }: { page: CheckupPage; place: TabPlace }) {
  const calls = useCalls(place, page.api.stage);
  if (!page.routes.length) return <Nothing>This API has no routes to check yet.</Nothing>;
  const detail = `${page.verdict.detail} ${calledWords(calls.tests)}`.trim();
  return (
    <>
      <VerdictPanel verdict={{ ...page.verdict, detail }} links={[]} asks={asksOf(page.answers)} />
      <Matrix page={page} place={place} calls={calls} />
      <Passing checks={page.passing} step={3} />
      <Unread errors={page.errors} />
    </>
  );
}

export function CheckupTab({ place }: { place: TabPlace }) {
  const [readings, again] = useReadings();
  const options = { stage: place.stage };
  const read = useRead<CheckupPage>(
    checksAddress(CHECKUP_TAB, place.name, readings ? { ...options, refresh: "true", n: String(readings) } : options),
  );
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-2">
        <span class={QUIET}>Worked out from the settings. Nothing is called until you ask.</span>
        <span class="tw:ml-auto" />
        <ReadAgain reading={read.reading} onRead={again} />
      </div>
      <TabState name={place.name} read={read} what="every route's checks" />
      {read.data ? <Body page={read.data} place={place} /> : null}
    </>
  );
}
