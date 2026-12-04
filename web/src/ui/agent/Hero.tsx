/**
 * The Agent page before the first question: the agent's mark at the centre of the services it reads, circling slowly
 * (still under reduced motion), the question box front and centre, the shared commands (/health, /cost ...: a click
 * runs one across every service it reads), the questions worth starting with, and what it promises: it only reads, it
 * cites where each fact came from, and it checks its answer before showing it.
 */

import { ArrowUpRight, BadgeCheck, Quote, ShieldCheck, Sparkles } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { AgentCommandInfo, AgentSetup, Suggestion } from "../../api/agent";
import { distinctServices, greeting, serviceLook } from "../../lib/agent";
import { RegionTag } from "../RegionPicker";
import { AgentMark, ServiceBadge, ServiceBadges } from "./parts";

const ORBIT_SIZE = 248;
const ORBIT_RADIUS = 104;
const FULL_TURN = 360;

const ORBIT = [
  "aa-ag-orbit tw:relative tw:flex-none tw:grid tw:place-items-center",
  "tw:[&_.aa-ag-ring]:absolute tw:[&_.aa-ag-ring]:rounded-full tw:[&_.aa-ag-ring]:border",
  "tw:[&_.aa-ag-ring]:border-dashed tw:[&_.aa-ag-ring]:border-line-2",
].join(" ");
const SPINNER = [
  "aa-ag-spinner tw:absolute tw:inset-0 tw:[animation:aa-ag-turn_90s_linear_infinite]",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const PLANET = [
  "aa-ag-planet tw:absolute tw:top-1/2 tw:left-1/2 tw:w-9 tw:h-9 tw:-mt-[18px] tw:-ml-[18px] tw:grid",
  "tw:place-items-center tw:rounded-[11px] tw:bg-surface tw:border tw:border-line",
  "tw:[box-shadow:0_6px_16px_-8px_rgba(43,38,34,.35)]",
].join(" ");
const UPRIGHT = "aa-ag-upright tw:[animation:aa-ag-turn_90s_linear_infinite_reverse] tw:motion-reduce:[animation:none]";
const HALO = [
  "aa-ag-halo tw:absolute tw:w-40 tw:h-40 tw:rounded-full tw:pointer-events-none",
  "tw:[background:radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_22%,transparent),transparent)]",
  "tw:[animation:aa-ag-glow_5s_ease-in-out_infinite] tw:motion-reduce:[animation:none]",
].join(" ");
const KICKER =
  "aa-ag-kicker tw:m-0 tw:text-accent tw:text-[.8rem] tw:font-semibold tw:uppercase tw:[letter-spacing:.14em]";
const TITLE = [
  "aa-ag-title tw:m-0 tw:text-ink tw:text-[clamp(2rem,4vw,2.9rem)] tw:font-semibold tw:leading-[1.08]",
  "tw:[letter-spacing:-.025em] tw:[text-wrap:balance]",
].join(" ");
const LEDE =
  "aa-ag-lede tw:m-0 tw:max-w-[40rem] tw:text-muted tw:text-[1.02rem] tw:leading-[1.6] tw:[text-wrap:pretty]";
const SUGGESTION = [
  "aa-ag-suggestion tw:group tw:flex tw:flex-col tw:gap-3 tw:p-4 tw:text-left tw:border tw:border-line",
  "tw:rounded-2xl tw:bg-surface tw:cursor-pointer tw:[box-shadow:var(--shadow)]",
  "tw:[transition:border-color_.15s_ease,transform_.15s_ease,box-shadow_.2s_ease] tw:motion-reduce:[transition:none]",
  "tw:hover:border-accent tw:hover:-translate-y-0.5 tw:motion-reduce:hover:translate-y-0",
  "tw:hover:[box-shadow:0_12px_26px_-16px_rgba(43,38,34,.35)]",
  "tw:[&:is(html_*)]:[font:inherit] tw:[&:is(html_*)]:text-ink",
  "tw:[animation:aa-rise_.5s_ease_both] tw:motion-reduce:[animation:none]",
].join(" ");
const COMMAND = [
  "aa-ag-command tw:inline-flex tw:items-center tw:gap-2 tw:py-1.5 tw:pl-2.5 tw:pr-3 tw:border tw:border-line",
  "tw:rounded-full tw:bg-surface tw:cursor-pointer tw:text-[.86rem] tw:[&:is(html_*)]:[font:inherit]",
  "tw:[&:is(html_*)]:text-ink tw:hover:border-accent tw:[transition:border-color_.15s_ease]",
  "tw:motion-reduce:[transition:none] tw:[&_code]:font-mono tw:[&_code]:text-accent-deep tw:[&_code]:text-[.82rem]",
].join(" ");
const PROMISE = [
  "aa-ag-promise tw:flex tw:items-start tw:gap-3 tw:m-0 tw:text-[.86rem] tw:text-muted tw:leading-[1.5]",
  "tw:[&_strong]:block tw:[&_strong]:text-ink tw:[&_strong]:font-semibold tw:[&_strong]:text-[.9rem]",
].join(" ");
const PROMISE_ICON =
  "tw:flex-none tw:grid tw:place-items-center tw:w-8 tw:h-8 tw:rounded-[10px] tw:bg-accent-soft tw:text-accent";

/** The services the agent reads, placed round a ring that turns slowly, its mark at the centre. */
function Orbit({ services }: { services: string[] }) {
  const shown = distinctServices(services).filter((code) => serviceLook(code).icon);
  const step = FULL_TURN / Math.max(shown.length, 1);
  return (
    <div class={ORBIT} style={{ width: `${ORBIT_SIZE}px`, height: `${ORBIT_SIZE}px` }} aria-hidden="true">
      <span class="aa-ag-ring" style={{ inset: `${ORBIT_SIZE / 2 - ORBIT_RADIUS}px` }} />
      <span class="aa-ag-ring tw:opacity-60" style={{ inset: `${ORBIT_SIZE / 2 - ORBIT_RADIUS / 2}px` }} />
      <span class={HALO} />
      <div class={SPINNER}>
        {shown.map((code, index) => (
          <span
            key={code}
            class={PLANET}
            style={{
              transform: `rotate(${index * step}deg) translateX(${ORBIT_RADIUS}px) rotate(${-index * step}deg)`,
            }}
          >
            <span class={UPRIGHT}>
              <ServiceBadge code={code} size={22} />
            </span>
          </span>
        ))}
      </div>
      <span class="tw:[animation:aa-ag-float_6s_ease-in-out_infinite] tw:motion-reduce:[animation:none]">
        <AgentMark size={68} busy />
      </span>
    </div>
  );
}

function PromiseLine({
  icon,
  title,
  children,
}: {
  icon: ComponentChildren;
  title: string;
  children: ComponentChildren;
}) {
  return (
    <p class={PROMISE}>
      <span class={PROMISE_ICON}>{icon}</span>
      <span>
        <strong>{title}</strong>
        {children}
      </span>
    </p>
  );
}

function names(titles: string[]): string {
  if (titles.length < 2) return titles.join("");
  return `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}`;
}

/** The commands every service shares, each a button that runs it everywhere; a line on how to see the others. */
function Commands({ commands, onCommand }: { commands: AgentCommandInfo[]; onCommand: (c: AgentCommandInfo) => void }) {
  const shared = commands.filter((command) => command.shared);
  if (!shared.length) return null;
  return (
    <div class="aa-ag-commands tw:flex tw:flex-col tw:items-center tw:gap-2.5 tw:w-full tw:max-w-[760px]">
      <div class="tw:flex tw:flex-wrap tw:justify-center tw:gap-2">
        {shared.map((command) => (
          <button
            key={command.name}
            type="button"
            class={COMMAND}
            title={`${command.about} Across every service it reads.`}
            onClick={() => onCommand(command)}
          >
            <Sparkles size={13} aria-hidden="true" class="tw:text-accent" />
            <code>/{command.name}</code>
            {command.title}
          </button>
        ))}
      </div>
      <p class="tw:m-0 tw:text-muted tw:text-[.8rem]">
        Type <kbd>/</kbd> for all {commands.length} commands, or open one from a service's side for the thing you have
        open.
      </p>
    </div>
  );
}

/** The empty conversation: the orbit, the title, the box (`composer`), the commands and what to ask. */
export function Hero({
  setup,
  composer,
  model,
  onPick,
  onCommand,
}: {
  setup: AgentSetup;
  composer: ComponentChildren;
  model: ComponentChildren;
  onPick: (suggestion: Suggestion) => void;
  onCommand: (command: AgentCommandInfo) => void;
}) {
  const services = setup.toolkits.flatMap((toolkit) => toolkit.services);
  const reads = setup.toolkits.filter((toolkit) => toolkit.services.length).map((toolkit) => toolkit.title);
  return (
    <section class="aa-ag-hero tw:flex tw:flex-col tw:items-center tw:gap-7 tw:pt-[clamp(8px,4vh,48px)] tw:pb-6">
      <Orbit services={services} />
      <header class="tw:flex tw:flex-col tw:items-center tw:gap-3 tw:text-center">
        <p class={KICKER}>{greeting(new Date().getHours())}</p>
        <h1 class={TITLE}>Ask your AWS account anything.</h1>
        <p class={LEDE}>
          The agent reads {names(reads) || "your account"} for you, in{" "}
          {setup.region ? <RegionTag code={setup.region} /> : "your region"}, and shows every step it takes, every AWS
          call it makes and where each fact in its answer came from.
        </p>
      </header>
      {model}
      <div class="tw:w-full tw:max-w-[760px]">{composer}</div>
      <Commands commands={setup.commands} onCommand={onCommand} />
      {setup.suggestions.length ? (
        <div class="aa-ag-suggestions tw:w-full tw:max-w-[980px] tw:flex tw:flex-col tw:gap-3">
          <p class="tw:m-0 tw:text-center tw:text-muted tw:text-[.82rem]">Or start with one of these</p>
          <div class="tw:grid tw:gap-3 tw:grid-cols-[repeat(auto-fill,minmax(270px,1fr))]">
            {setup.suggestions.map((suggestion, index) => (
              <button
                key={suggestion.question}
                type="button"
                class={SUGGESTION}
                style={{ animationDelay: `${index * 60}ms` }}
                onClick={() => onPick(suggestion)}
              >
                <span class="tw:flex tw:items-center tw:justify-between tw:gap-2">
                  <ServiceBadges codes={suggestion.services} size={20} />
                  <ArrowUpRight
                    class="tw:text-muted tw:group-hover:text-accent"
                    size={16}
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </span>
                <span class="tw:text-[.98rem] tw:font-medium tw:leading-[1.4]">{suggestion.question}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div class="aa-ag-promises tw:w-full tw:max-w-[980px] tw:grid tw:gap-5 tw:pt-5 tw:border-t tw:border-line tw:grid-cols-[repeat(auto-fit,minmax(240px,1fr))]">
        <PromiseLine icon={<ShieldCheck size={16} aria-hidden="true" />} title="It only reads">
          Every AWS call goes through a guard that refuses anything but Get, List and Describe.
        </PromiseLine>
        <PromiseLine icon={<Quote size={16} aria-hidden="true" />} title="Every fact is cited">
          Click a number in an answer to see the tool call it came from, and the data that call returned.
        </PromiseLine>
        <PromiseLine icon={<BadgeCheck size={16} aria-hidden="true" />} title="Checked before it's shown">
          Names, numbers and regions are checked against what the tools returned, and a draft that doesn't hold is sent
          back.
        </PromiseLine>
      </div>
    </section>
  );
}
