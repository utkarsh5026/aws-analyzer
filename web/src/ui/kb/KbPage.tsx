/**
 * A Bedrock knowledge base's own page (`#/bedrock_kb/@kb/support-docs`): its name and what the search already knows
 * about it, then its tabs. Files (FilesTab: every file next to Bedrock's record of it, one open beside the list with
 * its chunks) and Overview (OverviewTab: the verdict, its files as squares, what to fix) are the page's own; Syncs is
 * its command's report (syncs), run once when its tab opens. A call in a report about this knowledge base opens its
 * place here: file(...) opens that file.
 */

import type { LucideIcon } from "lucide-preact";
import { Files, LayoutDashboard, RefreshCw } from "lucide-preact";
import type { Resource, Service } from "../../api/types";
import { copyText } from "../../blocks/actions";
import {
  BEDROCK_KB,
  FILES_TAB,
  KB_FIRST_TAB,
  KB_TABS,
  type KbTab,
  kbCommandArguments,
  kbPage,
  kbPageForAction,
  kbTabOf,
} from "../../lib/kbPages";
import type { Route } from "../../lib/route";
import { indexes } from "../../state";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { ReportTab } from "../ReportTab";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { FilesTab } from "./FilesTab";
import { OverviewTab } from "./OverviewTab";

const PAGEFACTS = [
  "aa-pagefacts tw:flex tw:flex-wrap tw:gap-[6px_22px] tw:mt-2 tw:mx-0 tw:mb-0 tw:[&_div]:flex",
  "tw:[&_div]:gap-1.5 tw:[&_div]:items-baseline tw:[&_dt]:text-muted tw:[&_dt]:text-[.76rem]",
  "tw:[&_dt]:font-semibold tw:[&_dt]:[letter-spacing:.04em] tw:[&_dt]:uppercase tw:[&_dd]:m-0",
  "tw:[&_dd]:text-[.9rem]",
].join(" ");

const MOST_FACTS = 4;

function knownResource(name: string): Resource | undefined {
  return indexes.value.get(BEDROCK_KB)?.resources.find((resource) => resource.name === name);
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

/** Each tab's line drawing, beside its name. */
const TAB_ICONS: Record<string, LucideIcon> = {
  [KB_FIRST_TAB]: LayoutDashboard,
  [FILES_TAB]: Files,
  syncs: RefreshCw,
};

function KbTabLink({ name, tab, isOn }: { name: string; tab: KbTab; isOn: boolean }) {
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
          href={kbPage(name, tab.key)}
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

function TabBar({ name, picked }: { name: string; picked: KbTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {KB_TABS.map((tab) => (
        <KbTabLink key={tab.key} name={name} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

function TabBody({ service, route, tab }: { service: Service; route: Route; tab: KbTab }) {
  if (tab.key === KB_FIRST_TAB) return <OverviewTab key={route.name} service={service} name={route.name} />;
  if (!tab.command) return <FilesTab key={route.name} service={service} name={route.name} args={route.args} />;
  const command = service.commands.find((each) => each.name === tab.command);
  if (!command) return <p class={QUIET}>{`The page doesn't offer ${tab.command}(), which draws ${tab.label}.`}</p>;
  return (
    <ReportTab
      key={`${tab.key}|${JSON.stringify(route.args)}`}
      service={service}
      command={command}
      formTexts={kbCommandArguments(route.name, route.args)}
      pageFor={(action) => kbPageForAction(route.name, action)}
    />
  );
}

export function KbPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = kbTabOf(route.args);
  return (
    <>
      <div class={`${HEAD} aa-pagehead`}>
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {" › "}
          <a href={`#/${service.key}`}>{service.title}</a>
          {" › knowledge base"}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          <code>{name}</code>
          <button
            class={GHOST}
            type="button"
            title="Copy the call that shows this knowledge base in a notebook cell"
            onClick={() => copyText(`ui.kb_info('${name}')`)}
          >
            Copy as cell
          </button>
        </h1>
        <Facts name={name} />
      </div>
      <TabBar name={name} picked={tab} />
      <TabBody service={service} route={route} tab={tab} />
    </>
  );
}
