/**
 * What needs attention, service by service. A service's page checks it when it opens (its overview, through GET
 * /api/attention/<service>: only that service is read) and leads with what it found; Home lists the services checked
 * so far and says the others haven't been read. Every name a concern points at opens its report.
 */

import { CircleCheck, RotateCw } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api/client";
import type { Attention, Checked, Concern, Service } from "../api/types";
import { readAgo } from "../lib/ago";
import { countLevels, countsText, levelWord, worstLevel } from "../lib/attention";
import { ownServices } from "../lib/bedrock";
import { openRoute } from "../lib/pages";
import { routeFor } from "../lib/route";
import { attentions, keepAttention, reports } from "../state";
import { ServiceIcon } from "./bits";
import { Icon } from "./Icon";
import { GHOST, LABEL, LEVEL, QUIET, SHINE, SPIN } from "./look";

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

/** One concern: how bad, what's wrong, why and what to do, and the names it's about. */
export function ConcernLine({ service, concern }: { service: Service; concern: Concern }) {
  return (
    <li class={CONCERN}>
      <LevelPill level={concern.level} />
      <div>
        <p class="aa-concern-head tw:font-semibold tw:leading-[1.45]">{concern.headline}</p>
        {concern.detail ? (
          <p class="aa-concern-detail tw:text-muted tw:text-[.88rem] tw:leading-[1.5]">{concern.detail}</p>
        ) : null}
        <TargetLinks service={service} concern={concern} />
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

/** Every check passed: a tick with a few sparks off it. */
function Passed({ call }: { call: string }) {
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
      {`Every check ${call} makes passed.`}
    </p>
  );
}

function Concerns({ service, attention }: { service: Service; attention: Attention }) {
  const [showAll, setShowAll] = useState(false);
  if (attention.note) return <p class={`${ATTENTION_NOTE} aa-bad`}>{attention.note}</p>;
  if (!attention.concerns.length) {
    return <Passed call={attention.call} />;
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
  const counts = attention ? countsText(countLevels(attention.concerns)) : "";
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
          <Cards attention={attention} />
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
  const checkable = ownServices(services).filter((service) => service.checkable);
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
              <span class={worst ? `${CHECKED_LEVEL} aa-checked-${worst}` : GOOD}>
                {attention.note ? "couldn't read it" : countsText(countLevels(attention.concerns))}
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
