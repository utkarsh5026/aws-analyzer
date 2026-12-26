/**
 * An API's Why it failed tab, a conversation with Nim: tell it what the caller saw (paste anything, or pick the error
 * from the ones API Gateway gives) and it says what it means, at which gate the call stopped, and which of the reasons
 * for that error it is, each checked against the API's settings and log, with the command that fixes it. Before anything
 * is asked, the gates show where the log's calls stop. The kind and route picked are in the address; what's pasted never is.
 */

import type { LucideIcon } from "lucide-preact";
import { Check, CircleHelp, Search, TriangleAlert, X } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import type { ErrorKind, GateStep, Reason, WhyAnswer, WhyPage } from "../../api/apiChecks";
import { api } from "../../api/client";
import { checksAddress } from "../../lib/apiChecks";
import { CHANGES_TAB, TEST_TAB, WHY_TAB } from "../../lib/apiPage";
import { apiTabPage } from "../../lib/apiTabs";
import { asksOf } from "../../lib/nimAnswers";
import { CodeCard } from "../CodeCard";
import { Icon } from "../Icon";
import { CHIP, GHOST, OV_ENTER, QUIET } from "../look";
import { SmallTrouble } from "../nim/Said";
import { BUTTON, VerdictPanel } from "../overview/Parts";
import { useRead } from "../useRead";
import { CallTrip } from "./CallTrip";
import { Gates } from "./Gates";
import { LogNote, PANEL, PANEL_HEAD, ReadAgain, type TabPlace, TabState, Unread, useReadings } from "./TabParts";

const PASTE_HINT = `Paste anything they got, for example:

GET https://…/prod/orders/A-1/items
403 {"message":"Missing Authentication Token"}`;
const PASTE = [
  "aa-why-paste tw:block tw:w-full tw:h-32 tw:box-border tw:resize-y tw:py-2.5 tw:px-3 tw:border tw:border-line-2",
  "tw:rounded-lg tw:bg-paper tw:text-ink tw:[font:.82rem/1.55_var(--mono)] tw:focus:outline-none",
  "tw:focus:border-accent tw:placeholder:text-muted",
].join(" ");
const ASK = "tw:grid tw:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] tw:gap-6 tw:items-start";
const REASON = [
  "aa-why-reason tw:grid tw:grid-cols-[26px_minmax(0,1fr)_auto] tw:gap-x-3 tw:py-3 tw:border-t tw:border-line",
  "tw:first:border-t-0",
].join(" ");
const REASON_PILL = [
  "tw:self-start tw:py-px tw:px-2 tw:rounded-full tw:text-[.74rem] tw:font-semibold tw:bg-paper-2 tw:text-muted",
  "tw:whitespace-nowrap tw:[.aa-why-it_&]:bg-bad-soft tw:[.aa-why-it_&]:text-bad",
  "tw:[.aa-why-likely_&]:bg-warn-soft tw:[.aa-why-likely_&]:text-warn",
].join(" ");

const REASON_LOOKS: Record<string, { icon: LucideIcon; words: string; colour: string }> = {
  it: { icon: X, words: "This is it", colour: "tw:text-bad" },
  likely: { icon: TriangleAlert, words: "Likely", colour: "tw:text-warn" },
  no: { icon: Check, words: "Ruled out", colour: "tw:text-ok" },
};
const UNSURE = { icon: CircleHelp, words: "Can't tell", colour: "tw:text-muted" };
const TAB_WORDS: Record<string, string> = {
  changes: "See what isn't deployed",
  test: "Try it on the Test tab",
  stages: "Open Stages",
  routes: "Open Routes",
  performance: "See where the time goes",
  errors: "See the failed calls",
};

/** What was pasted and its answer, kept by the page while the tab is open. */
interface Pasting {
  text: string;
  setText: (text: string) => void;
  page: WhyPage | null;
  reading: boolean;
  error: string;
  ask: () => void;
  clear: () => void;
}

function usePasting(place: TabPlace): Pasting {
  const [text, setText] = useState("");
  const [page, setPage] = useState<WhyPage | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const clear = () => {
    setPage(null);
    setError("");
  };
  const ask = async () => {
    if (!text.trim() || reading) return;
    setReading(true);
    setError("");
    try {
      setPage(await api<WhyPage>(checksAddress(WHY_TAB, place.name), { text, stage: place.stage }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setReading(false);
    }
  };
  return { text, setText, page, reading, error, ask, clear };
}

function KindChips({ kinds, picked, onPick }: { kinds: ErrorKind[]; picked: string; onPick: (key: string) => void }) {
  return (
    <div class="tw:flex tw:flex-wrap tw:gap-1.5">
      {kinds.map((kind) => (
        <button
          key={kind.key}
          type="button"
          class={`${CHIP}${kind.key === picked ? " aa-on" : ""}`}
          aria-pressed={kind.key === picked}
          title={kind.means}
          onClick={() => onPick(kind.key === picked ? "" : kind.key)}
        >
          {kind.title}
        </button>
      ))}
    </div>
  );
}

/** The two ways to ask: a paste, which may name the route and the request, or the kind of error alone. */
function AskBox(props: { pasting: Pasting; kinds: ErrorKind[]; picked: string; onPick: (key: string) => void }) {
  const { pasting, kinds, picked, onPick } = props;
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 1 }} aria-label="Ask about an error">
      <div class={ASK}>
        <div>
          <div class={PANEL_HEAD}>
            <h2>Paste what the caller saw</h2>
          </div>
          <textarea
            class={PASTE}
            aria-label="What the caller saw"
            placeholder={PASTE_HINT}
            spellcheck={false}
            value={pasting.text}
            onInput={(event) => pasting.setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") pasting.ask();
            }}
          />
          <div class="tw:flex tw:items-center tw:gap-3 tw:mt-2.5">
            <button
              type="button"
              class={`${BUTTON} aa-primary tw:cursor-pointer tw:disabled:opacity-50 tw:disabled:cursor-default`}
              disabled={!pasting.text.trim() || pasting.reading}
              onClick={pasting.ask}
            >
              <Icon of={Search} size={14} />
              {pasting.reading ? "Looking…" : "Find out why"}
            </button>
            <span class={QUIET}>A response, a browser's error, a curl or a request ID. It isn't saved.</span>
          </div>
          {pasting.error ? <SmallTrouble class="tw:mt-2 tw:mb-0">{pasting.error}</SmallTrouble> : null}
        </div>
        <div>
          <div class={PANEL_HEAD}>
            <h2>Or pick the error</h2>
          </div>
          <KindChips kinds={kinds} picked={picked} onPick={onPick} />
        </div>
      </div>
    </section>
  );
}

function ReasonRow({ reason, place, stage }: { reason: Reason; place: TabPlace; stage: string }) {
  const look = REASON_LOOKS[reason.state] ?? UNSURE;
  const isOpen = reason.state !== "no";
  return (
    <li class={`${REASON} aa-why-${reason.state}`}>
      <span class={`tw:pt-0.5 ${look.colour}`}>
        <Icon of={look.icon} size={17} />
      </span>
      <div class="tw:min-w-0">
        <b class={isOpen ? "tw:font-semibold" : "tw:font-medium tw:text-muted"}>{reason.title}</b>
        <p class="tw:mt-0.5 tw:mb-0 tw:text-[.88rem] tw:text-muted tw:max-w-[88ch]">{reason.why}</p>
        {isOpen && reason.command ? (
          <div class="tw:mt-2">
            <CodeCard code={reason.command} />
          </div>
        ) : null}
        {isOpen && reason.tab ? (
          <a class={`${GHOST} tw:mt-2`} href={apiTabPage(place.name, reason.tab, stage)}>
            {TAB_WORDS[reason.tab] ?? "Open it"}
          </a>
        ) : null}
      </div>
      <span class={REASON_PILL}>{look.words}</span>
    </li>
  );
}

const REASON_ORDER = ["it", "likely", "unknown", "no"];

function Reasons({ answer, place, stage }: { answer: WhyAnswer; place: TabPlace; stage: string }) {
  const ordered = [...answer.reasons].sort((a, b) => REASON_ORDER.indexOf(a.state) - REASON_ORDER.indexOf(b.state));
  if (!ordered.length) return null;
  return (
    <section class={`${PANEL} ${OV_ENTER}`} style={{ "--aa-step": 4 }} aria-label="Every reason, checked">
      <div class={PANEL_HEAD}>
        <h2>Every reason for this error, checked</h2>
        <span>from the settings and the log, nothing sent</span>
      </div>
      <ul class="tw:m-0 tw:p-0 tw:list-none">
        {ordered.map((reason) => (
          <ReasonRow key={reason.title} reason={reason} place={place} stage={stage} />
        ))}
      </ul>
    </section>
  );
}

/** Which route the error is about, to pick when the answer had to do without one or guessed it from the log. */
function RoutePick(props: { page: WhyPage; route: string; onPick: (route: string) => void }) {
  const { page, route, onPick } = props;
  if (page.routes.length < 2) return null;
  return (
    <label class="tw:flex tw:items-center tw:gap-2 tw:text-[.84rem] tw:text-muted">
      On which route?
      <select
        class="aa-why-route tw:h-8 tw:px-2 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink tw:text-[.84rem]"
        value={route}
        onChange={(event) => onPick(event.currentTarget.value)}
      >
        <option value="">Not sure</option>
        {page.routes.map((key) => (
          <option key={key} value={key}>
            {key}
          </option>
        ))}
      </select>
    </label>
  );
}

function answerLinks(answer: WhyAnswer, place: TabPlace, stage: string) {
  const links = answer.route
    ? [
        {
          label: "Test this route",
          href: apiTabPage(place.name, TEST_TAB, stage, { route: answer.route }),
          isPrimary: false,
        },
      ]
    : [];
  return [...links, { label: "What changed", href: apiTabPage(place.name, CHANGES_TAB, stage), isPrimary: false }];
}

function Answered({ page, answer, place }: { page: WhyPage; answer: WhyAnswer; place: TabPlace }) {
  return (
    <VerdictPanel
      key={`${answer.kind}${answer.route}`}
      verdict={answer.verdict}
      mood={answer.verdict.tone ? undefined : "puzzled"}
      links={answerLinks(answer, place, page.api.stage)}
      asks={asksOf(page.answers)}
    />
  );
}

/** Nim before it's asked: what to give it, and what the log says already. */
function Guide({ page }: { page: WhyPage }) {
  return (
    <VerdictPanel
      verdict={{
        headline: "Tell me what the caller saw, and I'll find out why.",
        detail: page.gates_say || "I check each reason for the error against this API's settings and its log.",
        tone: "",
      }}
      mood="asking"
      links={[]}
      asks={asksOf(page.answers)}
    />
  );
}

function gateCalls(step: GateStep, place: TabPlace, stage: string) {
  if (!step.stopped) return null;
  return (
    <a class={`${GHOST} tw:mt-2`} href={apiTabPage(place.name, "errors", stage)}>
      {step.stopped === 1
        ? "See the call it stopped"
        : `See the ${step.stopped.toLocaleString("en-US")} calls it stopped`}
    </a>
  );
}

function GatesOf({ page, place }: { page: WhyPage; place: TabPlace }) {
  const answer = page.answer;
  if (answer) return <Gates key="one" title="How far it got" sub={answer.route || answer.title} steps={answer.gates} />;
  const sub = page.calls
    ? `${page.calls.toLocaleString("en-US")} calls in the log, ${page.api.window}`
    : "no calls read";
  const more = (step: GateStep) => gateCalls(step, place, page.api.stage);
  return <Gates key="all" title="Where calls stop" sub={sub} steps={page.gates} more={more} />;
}

function Body(props: {
  page: WhyPage;
  place: TabPlace;
  pasting: Pasting;
  kind: string;
  onPick: (key: string) => void;
}) {
  const { page, place, pasting, kind, onPick } = props;
  const answer = page.answer;
  const pickRoute = (route: string) => {
    pasting.clear();
    location.hash = apiTabPage(place.name, WHY_TAB, place.stage, { kind: answer?.kind ?? kind, route });
  };
  return (
    <>
      {answer ? <Answered page={page} answer={answer} place={place} /> : <Guide page={page} />}
      <AskBox pasting={pasting} kinds={page.kinds} picked={answer?.kind ?? ""} onPick={onPick} />
      {answer && page.kinds.some((each) => each.key === answer.kind) ? (
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
          <RoutePick page={page} route={answer.route} onPick={pickRoute} />
          {answer.is_from_log ? <span class={QUIET}>taken from the log: every such call was to this route</span> : null}
        </div>
      ) : null}
      <div class={OV_ENTER} style={{ "--aa-step": 3 }}>
        <GatesOf page={page} place={place} />
      </div>
      {page.call ? (
        <section class={PANEL} aria-label="The call itself">
          <div class={PANEL_HEAD}>
            <h2>The call itself</h2>
            <span>{page.call.request_id}</span>
          </div>
          <CallTrip call={page.call} />
        </section>
      ) : null}
      {answer ? <Reasons answer={answer} place={place} stage={page.api.stage} /> : null}
      {answer ? null : <LogNote api={page.api} log={page.log} />}
      <Unread errors={page.errors} />
    </>
  );
}

export function WhyTab({ place }: { place: TabPlace }) {
  const { kind = "", route = "" } = place.args;
  const [readings, again] = useReadings();
  const pasting = usePasting(place);
  const options = { stage: place.stage, kind, route };
  const read = useRead<WhyPage>(
    checksAddress(WHY_TAB, place.name, readings ? { ...options, refresh: "true", n: String(readings) } : options),
  );
  useEffect(() => pasting.clear(), [kind, route, place.stage]);
  const pick = (key: string) => {
    pasting.clear();
    location.hash = apiTabPage(place.name, WHY_TAB, place.stage, { kind: key });
  };
  const page = pasting.page ?? read.data;
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-2">
        <span class={QUIET}>It reads settings and logs. Nothing is sent to your API.</span>
        <span class="tw:ml-auto" />
        {page?.answer ? (
          <button type="button" class={GHOST} onClick={() => pick("")}>
            Ask about another error
          </button>
        ) : null}
        <ReadAgain reading={read.reading} onRead={again} />
      </div>
      <TabState name={place.name} read={read} what="where its calls stop" />
      {page ? <Body page={page} place={place} pasting={pasting} kind={kind} onPick={pick} /> : null}
    </>
  );
}
