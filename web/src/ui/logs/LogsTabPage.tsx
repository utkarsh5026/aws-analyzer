/**
 * CloudWatch Logs' page, a tab at a time: `#/cloudwatch_logs/lines`, the newest lines of every busy log group in one
 * list, `#/cloudwatch_logs/request`, one request through every service, and `#/cloudwatch_logs/groups`, the log groups themselves. Each tab reads its own part of the region.
 */

import type { LucideIcon } from "lucide-preact";
import { Layers, Route, ScrollText } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { GROUPS_TAB, LINES_TAB, LOGS_TABS, type LogsTab, logsTabOf, REQUEST_TAB } from "../../lib/logsPage";
import { routeFor } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, HEAD, OV, PAGETABS, PAGETITLE } from "../look";
import { useGlide } from "../motion";
import { RegionTag } from "../RegionPicker";
import { pointerHandlers, WithTip } from "../TabTip";
import { GroupsTab } from "./GroupsTab";
import { LinesTab } from "./LinesTab";
import { RequestTab } from "./RequestTab";

const PAGE_FONT = "tw:[&_:is(button,input)]:[font-family:inherit]";
const TAB_ICONS: Record<string, LucideIcon> = { [LINES_TAB]: ScrollText, [REQUEST_TAB]: Route, [GROUPS_TAB]: Layers };

function TabLink({ service, tab, isOn }: { service: Service; tab: LogsTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? ScrollText;
  const badge = isOn ? "Showing" : undefined;
  return (
    <WithTip card={{ title: tab.label, icon: drawing, badge, about: tab.about, shows: tab.shows, reads: tab.reads }}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={routeFor(service.key, tab.key)}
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

/** The region's logs on the tab `tabKey`. */
export function LogsTabPage(props: { service: Service; args: Record<string, string>; tabKey: string }) {
  const { service, args, tabKey } = props;
  const tab = logsTabOf(tabKey);
  const [region, setRegion] = useState("");
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <>
      <div class={`${HEAD} aa-pagehead`}>
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {` › ${service.title} › ${tab.label}`}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          {service.title}
          {region ? <RegionTag code={region} /> : null}
        </h1>
      </div>
      <nav ref={bar} class={PAGETABS} aria-label="CloudWatch Logs' tabs">
        {LOGS_TABS.map((each) => (
          <TabLink key={each.key} service={service} tab={each} isOn={each.key === tab.key} />
        ))}
      </nav>
      <div class={`${OV} aa-lg ${PAGE_FONT}`}>
        {tab.key === GROUPS_TAB ? <GroupsTab args={args} onRegion={setRegion} /> : null}
        {tab.key === REQUEST_TAB ? <RequestTab args={args} onRegion={setRegion} /> : null}
        {tab.key === LINES_TAB ? <LinesTab args={args} onRegion={setRegion} /> : null}
      </div>
    </>
  );
}
