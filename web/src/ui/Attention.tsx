/**
 * What needs attention, service by service. A service's page checks it when it opens (its overview, through GET
 * /api/attention/<service>: only that service is read) and leads with what it found; Home lists the services checked
 * so far and says the others haven't been read. Every name a concern points at opens its report.
 */

import { CircleCheck, RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import type { Attention, Checked, Concern, ConcernCase, Service, Target } from "../api/types";
import { ActionsContext, Prose, type ReportActions } from "../blocks/actions";
import { Commands } from "../blocks/Findings";
import { readAgo } from "../lib/ago";
import { foundText, levelWord, worstLevel } from "../lib/attention";
import { formTextsOf } from "../lib/kbPages";
import { LAMBDA, openRoute, pageForCall } from "../lib/pages";
import { EVERY_REGION } from "../lib/regions";
import { routeFor } from "../lib/route";
import { attentions, catalog, keepAttention, reports } from "../state";
import { ServiceIcon } from "./bits";
import { Icon } from "./Icon";
import { GHOST, LABEL, LEVEL, QUIET, SHINE, SPIN } from "./look";
import { RegionTag } from "./RegionPicker";

const TARGETS = [
  "aa-targets tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-[5px] tw:[&_:is(a,code)]:py-0",
  "tw:[&_:is(a,code)]:px-2 tw:[&_:is(a,code)]:border tw:[&_:is(a,code)]:border-line-2",
  "tw:[&:is(html_*)_:is(a,code)]:rounded-full tw:[&_:is(a,code)]:text-ink",
  "tw:[&_:is(a,code)]:no-underline tw:[&_:is(a,code)]:[font:.8rem/1.7_var(--mono)]",
  "tw:[&_a:hover]:border-accent tw:[&_a:hover]:text-accent",
].join(" ");
const CONCERN = [
  "aa-concern tw:grid tw:grid-cols-[78px_minmax(0,1fr)] tw:gap-3 tw:[align-items:start] tw:py-[9px]",
  "tw:px-0 tw:border-t tw:border-t-line tw:first:border-t-0 tw:[&_p]:m-0",
  "tw:[.aa-concerns-small_&]:grid-cols-[minmax(0,1fr)] tw:[.aa-concerns-small_&]:gap-1",
  "tw:[.aa-concerns-small_&]:py-[7px] tw:[.aa-concerns-small_&]:px-0",
].join(" ");
const MINI_CARDS = [
  "aa-mini-cards tw:flex tw:flex-wrap tw:gap-2 tw:mt-3 tw:mx-0 tw:mb-0 tw:[&_div]:py-1.5",
  "tw:[&_div]:px-3 tw:[&_div]:border tw:[&_div]:border-line tw:[&:is(html_*)_div]:rounded-[9px]",
  "tw:[&_div]:bg-paper tw:[&_dt]:text-muted tw:[&_dt]:text-[.72rem] tw:[&_dd]:m-0",
  "tw:[&_dd]:font-semibold tw:[&_.aa-tone-warn_dd]:text-warn tw:[&_.aa-tone-bad_dd]:text-bad",
  "tw:[&_.aa-tone-ok_dd]:text-ok",
].join(" ");
const ATTENTION_NOTE = [
  "aa-attention-note tw:flex tw:items-center tw:gap-2 tw:mt-2.5 tw:mx-0 tw:mb-1 tw:text-muted",
  "tw:[&.aa-bad]:text-bad",
].join(" ");
const GOOD = "aa-good tw:[&]:text-ok";
const ATTENTION_META = [
  "aa-attention-meta tw:flex tw:flex-wrap tw:items-center tw:gap-[6px_14px] tw:mt-3 tw:mx-0 tw:mb-0",
  "tw:pt-2.5 tw:border-t tw:border-t-line tw:text-muted tw:text-[.82rem] tw:[&_a]:text-accent",
].join(" ");
const ATTENTION = [
  "aa-attention tw:max-w-[60rem] tw:mt-0 tw:mx-0 tw:mb-2 tw:pt-4 tw:px-5 tw:pb-3 tw:border",
  "tw:border-line tw:rounded-[13px] tw:bg-surface tw:[box-shadow:var(--shadow)]",
  "tw:[&.aa-worst-bad]:border-l-3 tw:[&.aa-worst-bad]:border-l-bad tw:[&.aa-worst-warn]:border-l-3",
  "tw:[&.aa-worst-warn]:border-l-warn",
].join(" ");
const ATTENTION_HEAD = [
  "aa-attention-head tw:flex tw:flex-wrap tw:items-baseline tw:gap-[4px_14px] tw:[&_h2]:m-0",
  "tw:[&_h2]:text-[1.08rem] tw:[&_h2]:font-semibold",
].join(" ");
const VERDICT = [
  "aa-verdict tw:mt-3 tw:mx-0 tw:mb-0 tw:py-2 tw:px-3 tw:border tw:border-line-2 tw:rounded-[9px]",
  "tw:font-semibold tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-warn]:border-warn",
  "tw:[&.aa-tone-ok]:border-ok",
].join(" ");
const CHECKED_LINE = [
  "aa-checked-line tw:grid tw:grid-cols-[20px_minmax(0,1fr)] tw:gap-[0_10px] tw:items-center tw:py-1.5",
  "tw:px-2 tw:rounded-lg tw:text-ink tw:no-underline tw:text-[.9rem] tw:hover:bg-paper-2 tw:[&_img]:w-5",
  "tw:[&_img]:h-5 tw:[&:is(html_*)_img]:rounded-sm tw:[&_img]:[grid-row:span_2]",
].join(" ");
const CHECKED_LEVEL =
  "aa-checked-level tw:[:where(&).aa-checked-bad]:text-bad tw:[:where(&).aa-checked-warn]:text-warn";

const DETAIL = "tw:m-0 tw:text-muted tw:text-[.88rem] tw:leading-[1.5]";
const CASE = "aa-concern-case tw:mt-2";
const NAMED_CASE = [
  "aa-concern-case tw:grid tw:grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] tw:gap-3 tw:items-center tw:mt-1.5",
  "tw:[&_.aa-b-command]:mt-0 tw:[.aa-concerns-small_&]:grid-cols-[minmax(0,1fr)] tw:[.aa-concerns-small_&]:gap-1",
].join(" ");
const LINK = "tw:[&:is(html_*)]:text-accent";
const CASE_NAME = "aa-case-name tw:font-mono tw:text-[.8rem] tw:font-medium tw:[overflow-wrap:anywhere]";

const SPARKS = [
  [0, -24],
  [18, -17],
  [25, 2],
  [16, 19],
  [-15, 18],
  [-22, 0],
  [-16, -18],
] as const;

const MOST_TARGETS = 6;
const FIRST_SHOWN = 6;
const FIRST_CASES = 3;
const EXAMPLE_REGIONS = ["us-west-2", "us-east-1"];

/** Where a service's check report shows, so "See the whole report" opens it without running it again. */
export function checkReportRoute(attention: Attention): string {
  return routeFor(attention.service, attention.command, { run: "1" });
}

/** What a service's check found, read when first asked for (or again with `checkAgain`). */
export function useAttention(service: Service) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  const check = async (refresh: boolean) => {
    setChecking(true);
    setError("");
    try {
      const path = `api/attention/${encodeURIComponent(service.key)}${refresh ? "?refresh=true" : ""}`;
      const checked = await api<Checked>(path);
      reports.set(checkReportRoute(checked.attention), checked.report);
      keepAttention(checked.attention);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (service.checkable && !attentions.value.has(service.key)) check(false);
  }, [service.key]);

  return { attention: attentions.value.get(service.key), checking, error, checkAgain: () => check(true) };
}

/** The pill before a concern: how bad it is. */
export function LevelPill({ level }: { level: Concern["level"] }) {
  return <span class={`${LEVEL} aa-level-${level}`}>{levelWord(level)}</span>;
}

function TargetLinks({ service, concern }: { service: Service; concern: Concern }) {
  const shown = concern.targets.slice(0, MOST_TARGETS);
  const left = concern.targets.length - shown.length;
  if (!shown.length) return null;
  return (
    <span class={TARGETS}>
      {shown.map((target) =>
        target.command ? (
          <a key={target.name} href={openRoute(service.key, target.command, target.arguments)}>
            {target.name}
          </a>
        ) : (
          <code key={target.name}>{target.name}</code>
        ),
      )}
      {left > 0 ? <span class={QUIET}>{`+${left} more`}</span> : null}
    </span>
  );
}

/** What a concern says about one resource alone, and its commands whole, each with a Copy button. */
function CaseLine({ service, each, target }: { service: Service; each: ConcernCase; target: Target | undefined }) {
  return (
    <li class={each.name ? NAMED_CASE : CASE}>
      {each.name ? (
        target?.command ? (
          <a class={`${CASE_NAME} ${LINK}`} href={openRoute(service.key, target.command, target.arguments)}>
            {each.name}
          </a>
        ) : (
          <strong class={CASE_NAME}>{each.name}</strong>
        )
      ) : null}
      <div class="tw:min-w-0">
        {each.parts.length ? (
          <p class={DETAIL}>
            <Prose parts={each.parts} shortCli />
          </p>
        ) : null}
        <Commands actions={each.commands.map((call) => ({ call, cli: true }))} />
      </div>
    </li>
  );
}

function Cases({ service, concern, cases }: { service: Service; concern: Concern; cases: ConcernCase[] }) {
  const [showAll, setShowAll] = useState(false);
  if (!cases.length) return null;
  const shown = showAll ? cases : cases.slice(0, FIRST_CASES);
  const left = cases.length - shown.length;
  return (
    <>
      <ul class="aa-concern-cases tw:m-0 tw:p-0 tw:list-none">
        {shown.map((each) => (
          <CaseLine
            key={`${each.name}.${each.commands.join()}`}
            service={service}
            each={each}
            target={concern.targets.find((target) => target.name === each.name)}
          />
        ))}
      </ul>
      {left > 0 ? (
        <button type="button" class={`${GHOST} aa-more-cases tw:mt-1.5`} onClick={() => setShowAll(true)}>
          {`Show ${left} more`}
        </button>
      ) : null}
    </>
  );
}

/** Whether the cases already name every resource, so their links needn't be listed again. */
function namesEveryTarget(concern: Concern): boolean {
  const named = new Set(concern.cases.map((each) => each.name));
  return concern.targets.every((target) => named.has(target.name));
}

/** What a concern's calls do: a command the service offers opens (on its thing's page, when it has one). */
function concernActions(service: Service): ReportActions {
  return {
    offered: new Set(service.commands.map((command) => command.name)),
    run: (action) => {
      const command = service.commands.find((each) => each.name === action.command);
      const texts = command ? formTextsOf(command, action) : null;
      if (command && texts)
        location.hash = pageForCall(service.key, action) ?? openRoute(service.key, command.name, texts);
    },
  };
}

/** One concern: how bad, what's wrong, why and what to do, the names it's about, and each one's fix to copy. */
export function ConcernLine({ service, concern, only }: { service: Service; concern: Concern; only?: string }) {
  const cases = only ? concern.cases.filter((each) => !each.name || each.name === only) : concern.cases;
  return (
    <li class={CONCERN}>
      <LevelPill level={concern.level} />
      <div class="tw:min-w-0">
        <p class="aa-concern-head tw:font-semibold tw:leading-[1.45]">{concern.headline}</p>
        <ActionsContext.Provider value={concernActions(service)}>
          {concern.parts.length ? (
            <p class={`${DETAIL} aa-concern-detail`}>
              <Prose parts={concern.parts} shortCli />
            </p>
          ) : null}
          {namesEveryTarget(concern) ? null : <TargetLinks service={service} concern={concern} />}
          <Cases service={service} concern={concern} cases={cases} />
        </ActionsContext.Provider>
      </div>
    </li>
  );
}

function Cards({ attention }: { attention: Attention }) {
  if (!attention.cards.length) return null;
  return (
    <dl class={MINI_CARDS}>
      {attention.cards.map(([label = "", value = "", tone = ""]) => (
        <div key={label} class={tone ? `aa-tone-${tone}` : ""}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The service has nothing in it, and where else to look. */
function NothingHere({ attention }: { attention: Attention }) {
  const region = catalog.value?.region ?? "";
  if (!attention.is_regional) return <p class={`${ATTENTION_NOTE} aa-check-empty`}>{`${attention.nothing} yet.`}</p>;
  const other = EXAMPLE_REGIONS.find((each) => each !== region);
  const isLambda = attention.service === LAMBDA;
  return (
    <div class="aa-check-empty tw:mt-2.5">
      <p class="tw:m-0 tw:font-semibold">
        {`${attention.nothing} in `}
        <RegionTag code={region} />
      </p>
      <p class={DETAIL}>
        {isLambda ? (
          <>
            {"Expected some? "}
            <a class={LINK} href={routeFor(LAMBDA, "list", { region: EVERY_REGION })}>
              Look in every region
            </a>
          </>
        ) : (
          "Expected some? They may be in another region: stop the server and start it there, for example:"
        )}
      </p>
      {isLambda ? null : <Commands actions={[{ call: `aws-analyzer serve --region ${other}`, cli: true }]} />}
    </div>
  );
}

/** Every check passed: a tick with a few sparks off it. */
function Passed({ title }: { title: string }) {
  return (
    <p class={`${ATTENTION_NOTE} ${GOOD} aa-passed tw:relative`}>
      <Icon of={CircleCheck} />
      {SPARKS.map(([x, y]) => (
        <span
          key={`${x}.${y}`}
          class="aa-spark"
          style={{ "--aa-go-x": `${x}px`, "--aa-go-y": `${y}px` }}
          aria-hidden="true"
        />
      ))}
      {`Nothing in ${title} needs attention: every check passed.`}
    </p>
  );
}

function Concerns({ service, attention }: { service: Service; attention: Attention }) {
  const [showAll, setShowAll] = useState(false);
  if (attention.note) return <p class={`${ATTENTION_NOTE} aa-bad`}>{attention.note}</p>;
  if (!attention.concerns.length) {
    return attention.nothing ? <NothingHere attention={attention} /> : <Passed title={service.title} />;
  }
  const shown = showAll ? attention.concerns : attention.concerns.slice(0, FIRST_SHOWN);
  const left = attention.concerns.length - shown.length;
  return (
    <>
      <ul class="aa-concerns tw:mt-3 tw:mx-0 tw:mb-0 tw:p-0 tw:list-none">
        {shown.map((concern) => (
          <ConcernLine
            key={`${concern.level}.${concern.headline}.${concern.detail}`}
            service={service}
            concern={concern}
          />
        ))}
      </ul>
      {left > 0 ? (
        <button type="button" class={`${GHOST} aa-more tw:mt-1.5`} onClick={() => setShowAll(true)}>
          {`Show ${left} more`}
        </button>
      ) : null}
    </>
  );
}

function CheckedLine({ attention, onAgain }: { attention: Attention; onAgain: () => void }) {
  const source = attention.from_memory ? "kept by the server" : `${attention.seconds} s from AWS`;
  return (
    <p class={ATTENTION_META}>
      <span>{`From ${attention.call} · checked ${readAgo(attention.checked_at)} · ${source}`}</span>
      <a href={checkReportRoute(attention)}>See the whole report</a>
      <button type="button" class={GHOST} onClick={onAgain}>
        <Icon of={RotateCw} />
        Check again
      </button>
    </p>
  );
}

/** A service page's first block: "Needs attention in <service>", checked when the page opens. */
export function NeedsAttention({ service, check }: { service: Service; check: ReturnType<typeof useAttention> }) {
  const { attention, checking, error, checkAgain } = check;
  if (!service.checkable) return null;
  const counts = attention ? foundText(attention) : "";
  return (
    <section class={`${ATTENTION}${attention ? ` aa-worst-${worstLevel(attention) || "none"}` : ""}`}>
      <div class={ATTENTION_HEAD}>
        <h2>{`Needs attention in ${service.title}`}</h2>
        <span class={QUIET}>{attention && !checking ? counts : `only ${service.title} is read`}</span>
      </div>
      {checking ? (
        <p class={ATTENTION_NOTE}>
          <span class={SPIN} aria-hidden="true" />
          <span class={SHINE}>{`Checking ${service.title}… only ${service.title} is read.`}</span>
        </p>
      ) : null}
      {error && !checking ? <p class={`${ATTENTION_NOTE} aa-bad`}>{error}</p> : null}
      {attention && !checking ? (
        <>
          {attention.verdict ? (
            <p class={`${VERDICT} aa-tone-${attention.tone || "warn"}`}>{attention.verdict}</p>
          ) : null}
          {attention.nothing ? null : <Cards attention={attention} />}
          <Concerns service={service} attention={attention} />
          <CheckedLine attention={attention} onAgain={checkAgain} />
        </>
      ) : null}
    </section>
  );
}

/** Asks the server for the checks it kept (after a reload), which reads nothing from AWS. */
function useKeptChecks() {
  useEffect(() => {
    api<{ checked: Attention[] }>("api/attention")
      .then((kept) => {
        for (const attention of kept.checked) keepAttention(attention);
      })
      .catch(() => undefined);
  }, []);
}

/** Home's "Checked so far": the services already checked and what they found; the others haven't been read. */
export function CheckedSoFar({ services }: { services: Service[] }) {
  useKeptChecks();
  const checkable = services.filter((service) => service.checkable);
  const checked = checkable.filter((service) => attentions.value.has(service.key));
  const waiting = checkable.filter((service) => !attentions.value.has(service.key));
  return (
    <section
      class="aa-checked tw:[.aa-home-card_&]:m-0 tw:flex tw:flex-col tw:gap-0.5 tw:mb-4.5"
      aria-label="Checked so far"
    >
      <p class={LABEL}>Checked so far</p>
      {checked.map((service) => {
        const attention = attentions.value.get(service.key) as Attention;
        const worst = worstLevel(attention);
        return (
          <a key={service.key} class={CHECKED_LINE} href={`#/${service.key}`}>
            <ServiceIcon service={service} />
            <span class="aa-checked-name">{service.title}</span>
            <span class="aa-checked-what tw:[grid-column:2] tw:text-muted tw:text-[.78rem]">
              <span class={worst ? `${CHECKED_LEVEL} aa-checked-${worst}` : attention.nothing ? "" : GOOD}>
                {foundText(attention)}
              </span>
              {` · ${readAgo(attention.checked_at)}`}
            </span>
          </a>
        );
      })}
      <p class={`${QUIET} aa-checked-rest tw:mt-1 tw:mx-2 tw:mb-0 tw:[&]:text-[.8rem] tw:leading-[1.5]`}>
        {checked.length
          ? `${waiting.length} other services haven't been checked. `
          : "Nothing checked yet: nothing is read until you pick a service. "}
        Opening a service checks it, and only it.
      </p>
    </section>
  );
}
