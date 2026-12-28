/**
 * A Lambda function's own page (`#/lambda_functions/@function/orders-etl`): its name and what the search already
 * knows about it, then its tabs. Overview (lambda/OverviewTab: its page as data), Settings (lambda/SettingsTab: every
 * setting in plain words, from the same page), Errors (ErrorsTab: its errors as
 * data, drawn with Recharts), Logs (RunsTab), Performance (lambda/PerformanceTab: its runs as data) and Cost
 * (lambda/CostTab: its cost worked out, and a memory what-if) and Code (lambda/CodeTab: its package's files, each
 * in colour, searched and with its Python names looked up), Changes (lambda/ChangesTab: what differs between two
 * of its versions, line by line) and Invoke (lambda/InvokeTab: runs it with events of
 * your own, every call's log lines arriving while it runs) are the page's own; a tab with a command and no component
 * of its own would show that command's report. A call in a report about this function opens its tab here, so following a failure from
 * its cause to its run stays on one page. Its problems can each be looked into by the agent, whose case is drawn under
 * the verdict (investigate/Investigations).
 */

import type { LucideIcon } from "lucide-preact";
import {
  CircleDollarSign,
  Code,
  Gauge,
  GitCompare,
  LayoutDashboard,
  Play,
  ScrollText,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-preact";
import type { Resource, Service } from "../api/types";
import { copyText } from "../blocks/actions";
import {
  CHANGES_TAB,
  CODE_TAB,
  COST_TAB,
  ERRORS_TAB,
  FIRST_TAB,
  FUNCTION_TABS,
  functionPage,
  INVOKE_TAB,
  LAMBDA,
  LOGS_TAB,
  type PageTab,
  PERFORMANCE_TAB,
  SETTINGS_TAB,
  tabOf,
} from "../lib/pages";
import type { Route } from "../lib/route";
import { indexes } from "../state";
import { ServiceIcon } from "./bits";
import { ErrorsTab } from "./ErrorsTab";
import { Icon } from "./Icon";
import { Investigations } from "./investigate/Investigations";
import { CodeTab } from "./lambda/CodeTab";
import { CostTab } from "./lambda/CostTab";
import { InvokeTab } from "./lambda/InvokeTab";
import { LazyChangesTab } from "./lambda/LazyChangesTab";
import { OverviewTab } from "./lambda/OverviewTab";
import { PerformanceTab } from "./lambda/PerformanceTab";
import { SettingsTab } from "./lambda/SettingsTab";
import { CRUMBS, GHOST, HEAD, PAGETABS, PAGETITLE } from "./look";
import { useGlide } from "./motion";
import { RunsTab } from "./RunsTab";
import { pointerHandlers, type TipCard, WithTip } from "./TabTip";
import { WatchPageButton } from "./watch/WatchButton";

const PAGEFACTS = [
  "aa-pagefacts tw:flex tw:flex-wrap tw:gap-[6px_22px] tw:mt-2 tw:mx-0 tw:mb-0 tw:[&_div]:flex",
  "tw:[&_div]:gap-1.5 tw:[&_div]:items-baseline tw:[&_dt]:text-muted tw:[&_dt]:text-[.76rem]",
  "tw:[&_dt]:font-semibold tw:[&_dd]:m-0",
  "tw:[&_dd]:text-[.9rem]",
].join(" ");

const MOST_FACTS = 5;

/** Each tab's line drawing, beside its name. */
const TAB_ICONS: Record<string, LucideIcon> = {
  [FIRST_TAB]: LayoutDashboard,
  [SETTINGS_TAB]: SlidersHorizontal,
  [ERRORS_TAB]: TriangleAlert,
  [LOGS_TAB]: ScrollText,
  [PERFORMANCE_TAB]: Gauge,
  [COST_TAB]: CircleDollarSign,
  [CODE_TAB]: Code,
  [CHANGES_TAB]: GitCompare,
  [INVOKE_TAB]: Play,
};

function knownResource(name: string): Resource | undefined {
  return indexes.value.get(LAMBDA)?.resources.find((resource) => resource.name === name);
}

function Facts({ name }: { name: string }) {
  const facts = knownResource(name)?.facts.slice(0, MOST_FACTS) ?? [];
  if (!facts.length) return null;
  return (
    <dl class={PAGEFACTS}>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PageTabLink({ name, tab, isOn }: { name: string; tab: PageTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? LayoutDashboard;
  const card: TipCard = {
    title: tab.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: tab.about,
    shows: tab.shows,
    reads: tab.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={functionPage(name, tab.key)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
        </a>
      )}
    </WithTip>
  );
}

function TabBar({ name, picked }: { name: string; picked: PageTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {FUNCTION_TABS.map((tab) => (
        <PageTabLink key={tab.key} name={name} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function TabBody({ service, route, tab }: { service: Service; route: Route; tab: PageTab }) {
  if (tab.key === FIRST_TAB)
    return <OverviewTab key={route.name} service={service} name={route.name} args={route.args} />;
  if (tab.key === SETTINGS_TAB) return <SettingsTab key={route.name} name={route.name} args={route.args} />;
  if (tab.key === PERFORMANCE_TAB)
    return <PerformanceTab key={route.name} service={service} name={route.name} args={route.args} />;
  if (tab.key === CODE_TAB) return <CodeTab key={route.name} name={route.name} args={route.args} />;
  if (tab.key === COST_TAB) return <CostTab key={route.name} name={route.name} args={route.args} />;
  if (tab.key === CHANGES_TAB)
    return <LazyChangesTab key={route.name} service={service} name={route.name} args={route.args} />;
  if (tab.key === INVOKE_TAB) {
    const { execution = "", step = "" } = route.args;
    return (
      <InvokeTab key={`${route.name}|${execution}|${step}`} service={service} name={route.name} args={route.args} />
    );
  }
  if (tab.key === ERRORS_TAB) return <ErrorsTab key={route.name} name={route.name} args={route.args} />;
  return <RunsTab key={`${route.name}|${JSON.stringify(route.args)}`} name={route.name} args={route.args} />;
}

export function FunctionPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = tabOf(route.args);
  return (
    <>
      <div class={`${HEAD} aa-pagehead`}>
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {" › "}
          <a href={`#/${service.key}`}>{service.title}</a>
          {" › function"}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          <code>{name}</code>
          <WatchPageButton route={route} />
          <button
            class={GHOST}
            type="button"
            title="Copy the call that shows this function in a notebook cell"
            onClick={() => copyText(`ui.function_info('${name}')`)}
          >
            Copy as cell
          </button>
        </h1>
        <Facts name={name} />
      </div>
      <TabBar name={name} picked={tab} />
      <Investigations key={name} service={LAMBDA} name={name} tab={tab.key}>
        <TabBody service={service} route={route} tab={tab} />
      </Investigations>
    </>
  );
}
