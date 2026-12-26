/**
 * An API's Test tab: pick a route, fill in what it needs, press Send, and Nim walks the call through the gates and says
 * how it went: how far it got, what came back, where the time went and what the backend logged. Only GET, HEAD and
 * OPTIONS are ever sent; a route that can change data is checked from its settings, with the command to run oneself.
 * The token and key typed here live in this page's memory: never in the address, never kept.
 */

import { useEffect, useState } from "preact/hooks";
import type { TestPage, TestResult, TestRoute } from "../../api/apiChecks";
import { api } from "../../api/client";
import { checksAddress, EMPTY_DRAFT, openedRoute, type TestDraft } from "../../lib/apiChecks";
import { ACCESS_READ, CHECKUP_TAB, TEST_TAB, WHY_TAB } from "../../lib/apiPage";
import { apiTabPage } from "../../lib/apiTabs";
import { asksOf } from "../../lib/nimAnswers";
import { CodeCard } from "../CodeCard";
import { JobCheck, type JobChecking, useJobCheck } from "../JobCheck";
import { OV_ENTER, QUIET } from "../look";
import { Nothing, Trouble } from "../nim/Said";
import { VerdictPanel } from "../overview/Parts";
import { useRead } from "../useRead";
import { Gates, useWalk } from "./Gates";
import { PANEL, PANEL_HEAD, ReadAgain, type TabPlace, TabState, Unread, useReadings } from "./TabParts";
import { TestForm } from "./TestForm";
import { TestAnswer, TestTrace } from "./TestResult";

const LAYOUT = "tw:grid tw:grid-cols-[370px_minmax(0,1fr)] tw:gap-4.5 tw:items-start";

interface Sending {
  result: TestResult | null;
  sending: boolean;
  error: string;
  send: () => void;
}

/** One test at a time, for the route and stage open; another route starts afresh. */
function useSend(place: TabPlace, stage: string, route: string, draft: TestDraft): Sending {
  const [result, setResult] = useState<TestResult | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setResult(null);
    setError("");
  }, [place.name, stage, route]);
  const send = async () => {
    setSending(true);
    setResult(null);
    setError("");
    const { apiKey, ...rest } = draft;
    try {
      setResult(await api<TestResult>(checksAddress(TEST_TAB, place.name), { ...rest, api_key: apiKey, route, stage }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setSending(false);
    }
  };
  return { result: result?.route === route ? result : null, sending, error, send };
}

function resultLinks(place: TabPlace, stage: string, result: TestResult) {
  if (!result.kind) return [];
  const href = apiTabPage(place.name, WHY_TAB, stage, { kind: result.kind, route: result.route });
  if (result.verdict.tone === "ok") return [{ label: `What a ${result.status} means`, href, isPrimary: false }];
  return [{ label: "Find out why", href, isPrimary: true }];
}

function dryWords(route: TestRoute): { headline: string; detail: string; tone: string } {
  if (route.sends || route.verdict.tone === "bad") return route.verdict;
  return { ...route.verdict, detail: `${route.verdict.detail} ${route.cant}`.trim() };
}

/** What Nim says: of the call that came back, of the one on its way, or of what the settings say before any is sent. */
function Said({ place, stage, route, sent }: { place: TabPlace; stage: string; route: TestRoute; sent: Sending }) {
  if (sent.sending) {
    const waits = route.usual_ms ? `It usually answers in about ${Math.round(route.usual_ms)} ms.` : "";
    return (
      <VerdictPanel
        verdict={{ headline: `I'm on my way to ${route.key}…`, detail: waits, tone: "" }}
        mood="working"
        links={[]}
      />
    );
  }
  if (sent.error) return <Trouble>{sent.error}</Trouble>;
  if (!sent.result) return <VerdictPanel verdict={dryWords(route)} links={[]} asks={asksOf(route.answers)} />;
  const isFine = sent.result.verdict.tone === "ok";
  return (
    <VerdictPanel
      verdict={sent.result.verdict}
      mood={isFine ? "cheering" : undefined}
      links={resultLinks(place, stage, sent.result)}
    />
  );
}

function gatesWords(sent: Sending): [string, string] {
  if (sent.sending) return ["On its way", "waiting for the answer"];
  if (sent.result) return ["How far it got", "from the answer it got"];
  return ["How far a call would get", "from the settings, nothing sent yet"];
}

function RouteView(props: { page: TestPage; route: TestRoute; place: TabPlace; sent: Sending; checking: JobChecking }) {
  const { page, route, place, sent, checking } = props;
  const walk = useWalk(sent.sending, sent.result?.gates ?? null);
  const steps = sent.result?.gates ?? route.gates;
  const [title, sub] = gatesWords(sent);
  return (
    <div class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
      <Said place={place} stage={page.api.stage} route={route} sent={sent} />
      {sent.sending || (sent.result && !checking.isBlocked) ? null : <JobCheck checking={checking} verb="Call" />}
      <Gates key={route.key} title={title} sub={sub} steps={steps} walk={walk} />
      {sent.result ? <TestAnswer result={sent.result} /> : null}
      {sent.result && page.has_log && sent.result.request_id ? (
        <TestTrace key={sent.result.request_id} name={place.name} stage={page.api.stage} result={sent.result} />
      ) : null}
      {route.sends ? null : (
        <section class={`${PANEL} ${OV_ENTER}`} aria-label="Call it yourself">
          <div class={PANEL_HEAD}>
            <h2>Call it yourself</h2>
            <span>in your terminal, when you mean to</span>
          </div>
          <CodeCard code={route.command} />
        </section>
      )}
    </div>
  );
}

function Body({ page, place }: { page: TestPage; place: TabPlace }) {
  const route = openedRoute(page.routes, place.args.route ?? "");
  const [draft, setDraft] = useState<TestDraft>(EMPTY_DRAFT);
  const sent = useSend(place, page.api.stage, route?.key ?? "", draft);
  const isSigned = Boolean(route?.is_signed && route.sends);
  const access = { route: route?.key ?? "", stage: page.api.stage };
  const checking = useJobCheck(isSigned ? checksAddress(ACCESS_READ, place.name, access) : "");
  if (!route) return <Nothing>This API has no routes to test yet.</Nothing>;
  const pick = (key: string) => {
    location.hash = apiTabPage(place.name, TEST_TAB, place.stage, { route: key });
  };
  return (
    <div class={LAYOUT}>
      <TestForm
        page={page}
        route={route}
        draft={draft}
        sending={sent.sending}
        checking={checking}
        onPick={pick}
        onChange={(changed) => setDraft({ ...draft, ...changed })}
        onSend={sent.send}
      />
      <RouteView page={page} route={route} place={place} sent={sent} checking={checking} />
    </div>
  );
}

export function TestTab({ place }: { place: TabPlace }) {
  const [readings, again] = useReadings();
  const options = { stage: place.stage };
  const read = useRead<TestPage>(
    checksAddress(TEST_TAB, place.name, readings ? { ...options, refresh: "true", n: String(readings) } : options),
  );
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-2">
        <span class={QUIET}>
          Nothing is sent until you press Send, and only GET, HEAD and OPTIONS ever are.{" "}
          <a href={apiTabPage(place.name, CHECKUP_TAB, place.stage)}>Check every route at once</a>
        </span>
        <span class="tw:ml-auto" />
        <ReadAgain reading={read.reading} onRead={again} />
      </div>
      <TabState name={place.name} read={read} what="its routes" />
      {read.data ? <Body page={read.data} place={place} /> : null}
      {read.data ? <Unread errors={read.data.errors} /> : null}
    </>
  );
}
