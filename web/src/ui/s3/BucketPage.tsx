/**
 * An S3 bucket's own page (`#/s3/@bucket/demo-lake`): its name, a link to browse its files and to Why 403?, then its
 * tabs. Health, Deleted files and Unfinished uploads are its commands' reports (bucket_info, deleted, uploads), each
 * run once when its tab opens; Connected to, Archive restore and Empty plan are the page's own. A
 * call in a report about this bucket opens its tab here. Nothing on it changes the bucket: what would is a command to
 * copy.
 */

import type { LucideIcon } from "lucide-preact";
import { Archive, FolderOpen, HeartPulse, ShieldQuestion, Trash2, Undo2, UploadCloud, Waypoints } from "lucide-preact";
import type { Service } from "../../api/types";
import { copyText } from "../../blocks/actions";
import {
  BUCKET_TABS,
  type BucketTab,
  browsePage,
  bucketCommandArguments,
  bucketPage,
  bucketPageForAction,
  bucketTabOf,
  CONNECTED_TAB,
  DELETED_TAB,
  EMPTY_TAB,
  HEALTH_TAB,
  RESTORE_TAB,
  UPLOADS_TAB,
  why403Page,
} from "../../lib/bucketPages";
import type { Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { CRUMBS, GHOST, HEAD, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { ReportTab } from "../ReportTab";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { EmptyTab } from "./EmptyTab";
import { LazyConnectedTab } from "./LazyConnected";
import { RestoreTab } from "./RestoreTab";

const PLAN_LINKS = [
  "aa-plan-links tw:flex tw:flex-wrap tw:items-center tw:gap-[8px_18px] tw:mt-2.5 tw:mx-0 tw:mb-0",
  "tw:text-[.92rem] tw:[&_a]:text-accent tw:[&_a]:no-underline tw:[&_a]:inline-flex",
  "tw:[&_a]:items-center tw:[&_a:hover]:underline",
].join(" ");
const PLAN_READONLY =
  "aa-plan-readonly tw:py-0.5 tw:px-2.5 tw:rounded-full tw:bg-paper-2 tw:text-muted tw:text-[.8rem]";

const TAB_ICONS: Record<string, LucideIcon> = {
  [HEALTH_TAB]: HeartPulse,
  [CONNECTED_TAB]: Waypoints,
  [DELETED_TAB]: Undo2,
  [UPLOADS_TAB]: UploadCloud,
  [RESTORE_TAB]: Archive,
  [EMPTY_TAB]: Trash2,
};

function TabLink({ name, tab, isOn }: { name: string; tab: BucketTab; isOn: boolean }) {
  const drawing = TAB_ICONS[tab.key] ?? HeartPulse;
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
          href={bucketPage(name, tab.key)}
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

function TabBody({ service, route, tab }: { service: Service; route: Route; tab: BucketTab }) {
  if (tab.key === RESTORE_TAB) return <RestoreTab key={route.name} bucket={route.name} args={route.args} />;
  if (tab.key === CONNECTED_TAB)
    return <LazyConnectedTab key={route.name} bucket={route.name} pick={route.args.pick ?? ""} />;
  if (tab.key === EMPTY_TAB) return <EmptyTab key={route.name} bucket={route.name} />;
  const command = service.commands.find((each) => each.name === tab.command);
  if (!command) return <p class={QUIET}>{`The page doesn't offer ${tab.command}(), which draws ${tab.label}.`}</p>;
  return (
    <ReportTab
      key={`${tab.key}|${JSON.stringify(route.args)}`}
      service={service}
      command={command}
      formTexts={bucketCommandArguments(route.name, tab, route.args)}
      pageFor={(action) => bucketPageForAction(route.name, action)}
    />
  );
}

export function BucketPage({ service, route }: { service: Service; route: Route }) {
  const name = route.name;
  const tab = bucketTabOf(route.args);
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <>
      <div class={`${HEAD} aa-pagehead`}>
        <p class={CRUMBS}>
          <a href="#/">Services</a>
          {" › "}
          <a href={`#/${service.key}`}>{service.title}</a>
          {" › bucket"}
        </p>
        <h1 class={PAGETITLE}>
          <ServiceIcon service={service} />
          <code>{name}</code>
          <button
            class={GHOST}
            type="button"
            title="Copy the call that shows this bucket in a notebook cell"
            onClick={() => copyText(`ui.bucket_info('${name}')`)}
          >
            Copy as cell
          </button>
        </h1>
        <p class={PLAN_LINKS}>
          <a href={browsePage(name)}>
            <Icon of={FolderOpen} />
            Browse its files
          </a>
          <a href={why403Page(`s3://${name}/`)}>
            <Icon of={ShieldQuestion} />
            Why 403?
          </a>
          <span class={PLAN_READONLY}>Read-only: nothing here changes the bucket</span>
        </p>
      </div>
      <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
        {BUCKET_TABS.map((each) => (
          <TabLink key={each.key} name={name} tab={each} isOn={each.key === tab.key} />
        ))}
      </nav>
      <TabBody service={service} route={route} tab={tab} />
    </>
  );
}
