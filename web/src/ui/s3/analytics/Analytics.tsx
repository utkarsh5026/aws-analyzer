/**
 * The S3 browser's Analytics (`#/s3/browse?uri=...&view=analytics`): the folder or bucket open in the browser looked
 * at whole, a tab per question about it (lib/s3Analytics.ts), under the browser's own address bar, so going up, down or
 * to another path stays in Analytics. With no bucket open it's every bucket at once: what needs attention in S3.
 */

import type { LucideIcon } from "lucide-preact";
import { ArrowDownWideNarrow, ChartPie, Copy, FileSearch, GitCompareArrows, History, Recycle } from "lucide-preact";
import type { Service } from "../../../api/types";
import {
  ANALYTICS_LOOKS,
  type AnalyticsLook,
  analyticsRoute,
  COMPARE_LOOK,
  DUPLICATES_LOOK,
  FILES_LOOK,
  INSIDE_LOOK,
  lookOf,
  lookOptions,
  RULE_LOOK,
  SPACE_LOOK,
  VERSIONS_LOOK,
} from "../../../lib/s3Analytics";
import { NeedsAttention, useAttention } from "../../Attention";
import { Icon } from "../../Icon";
import { OV, PAGETABS, QUIET, SR } from "../../look";
import { useGlide } from "../../motion";
import { pointerHandlers, type TipCard, WithTip } from "../../TabTip";
import { AddressBar } from "../AddressBar";
import { DuplicatesLook, InsideLook, VersionsLook } from "./CommandLooks";
import { CompareLook } from "./CompareLook";
import { FilesLook } from "./FilesLook";
import { RuleLook } from "./RuleLook";
import { SpaceLook } from "./SpaceLook";

const ICONS: Record<string, LucideIcon> = {
  [SPACE_LOOK]: ChartPie,
  [FILES_LOOK]: ArrowDownWideNarrow,
  [DUPLICATES_LOOK]: Copy,
  [VERSIONS_LOOK]: History,
  [RULE_LOOK]: Recycle,
  [COMPARE_LOOK]: GitCompareArrows,
  [INSIDE_LOOK]: FileSearch,
};

/** What every look is given: the folder, and its own options from the address. */
export interface LookProps {
  service: Service;
  uri: string;
  options: Record<string, string>;
}

function LookLink({ uri, look, isOn }: { uri: string; look: AnalyticsLook; isOn: boolean }) {
  const drawing = ICONS[look.key] ?? ChartPie;
  const card: TipCard = {
    title: look.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: look.about,
    shows: look.shows,
    reads: look.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={analyticsRoute(uri, look.key)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {look.label}
        </a>
      )}
    </WithTip>
  );
}

function LookBody({ look, ...props }: LookProps & { look: AnalyticsLook }) {
  switch (look.key) {
    case FILES_LOOK:
      return <FilesLook {...props} />;
    case DUPLICATES_LOOK:
      return <DuplicatesLook {...props} />;
    case VERSIONS_LOOK:
      return <VersionsLook {...props} />;
    case RULE_LOOK:
      return <RuleLook {...props} />;
    case COMPARE_LOOK:
      return <CompareLook {...props} />;
    case INSIDE_LOOK:
      return <InsideLook {...props} />;
    default:
      return <SpaceLook service={props.service} uri={props.uri} />;
  }
}

function EveryBucket({ service }: { service: Service }) {
  return (
    <div class="tw:mt-4">
      <NeedsAttention service={service} check={useAttention(service)} />
      <p class={QUIET}>Open a bucket or a folder to see what takes its space, its copies, old versions and more.</p>
    </div>
  );
}

export function Analytics({ service, args }: { service: Service; args: Record<string, string> }) {
  const uri = args.uri ?? "";
  const look = lookOf(args);
  const options = lookOptions(args);
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <div class="aa-s3 aa-an">
      <h1 class={SR}>{uri ? `Analytics of ${uri}` : "Analytics of every bucket"}</h1>
      <AddressBar
        uri={uri}
        deep={false}
        isAnalytics
        hrefOf={(folder) => analyticsRoute(folder, look.key)}
        consoleUrl=""
      />
      {uri ? (
        <>
          <nav ref={bar} class={`${PAGETABS} tw:[&]:mt-0`} aria-label="What to look at">
            {ANALYTICS_LOOKS.map((each) => (
              <LookLink key={each.key} uri={uri} look={each} isOn={each.key === look.key} />
            ))}
          </nav>
          <div class={OV}>
            <LookBody
              key={`${uri}|${look.key}|${JSON.stringify(options)}`}
              look={look}
              service={service}
              uri={uri}
              options={options}
            />
          </div>
        </>
      ) : (
        <EveryBucket service={service} />
      )}
    </div>
  );
}
