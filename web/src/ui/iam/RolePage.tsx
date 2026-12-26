/**
 * An IAM role's own page (`#/iam/@role/orders-etl`), drawn from the role read once (GET /api/iam/role,
 * server/iam_pages.py) and the services it used, which IAM takes a few seconds to write (GET /api/iam/usage). The
 * Overview says whether it's all right in one sentence, then its numbers in one strip, the map from who can use it to
 * what it can do, and what to fix. The other tabs take one side of that each, and Can it do this? asks IAM itself.
 */

import type { LucideIcon } from "lucide-preact";
import { FileKey, KeyRound, LayoutDashboard, RotateCw, ShieldCheck, Users } from "lucide-preact";
import { useState } from "preact/hooks";
import type { RolePage as Page, RoleUsage } from "../../api/iam";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import { changedAgo, readAgo } from "../../lib/ago";
import {
  CHECK_TAB,
  OVERVIEW_TAB,
  PERMISSIONS_TAB,
  POLICIES_TAB,
  ROLE_TABS,
  type RoleTab,
  roleAddress,
  rolePage,
  roleTabOf,
  TRUST_TAB,
  verdictLinks,
} from "../../lib/iam";
import { asksOf } from "../../lib/nimAnswers";
import type { Route } from "../../lib/route";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";
import { FL_STATUS, FL_STATUS_DOT } from "../listLook";
import { B_NOTE, CRUMBS, GHOST, HEAD, OV, OV_ENTER, PAGETABS, PAGETITLE, QUIET } from "../look";
import { useGlide } from "../motion";
import { Trouble } from "../nim/Said";
import { Counted, Fixes, METER, METER_FILL, STRIP, Stat, VerdictPanel, whole } from "../overview/Parts";
import { Waiting } from "../scenes/Scene";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";
import { type Read, useRead } from "../useRead";
import { CheckTab } from "./CheckTab";
import { PermissionsTab } from "./PermissionsTab";
import { PoliciesTab } from "./PoliciesTab";
import { RoleMap } from "./RoleMap";
import { RoleSide } from "./RoleSide";
import { TrustTab } from "./TrustTab";

const TAB_ICONS: Record<string, LucideIcon> = {
  [OVERVIEW_TAB]: LayoutDashboard,
  [PERMISSIONS_TAB]: ShieldCheck,
  [TRUST_TAB]: Users,
  [CHECK_TAB]: KeyRound,
  [POLICIES_TAB]: FileKey,
};

function TabLink({ name, tab, isOn }: { name: string; tab: RoleTab; isOn: boolean }) {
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
          href={rolePage(name, tab.key)}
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

function TabBar({ name, picked }: { name: string; picked: RoleTab }) {
  const bar = useGlide<HTMLElement>({ entersBelow: true });
  return (
    <nav ref={bar} class={PAGETABS} aria-label={`${name}'s tabs`}>
      {ROLE_TABS.map((tab) => (
        <TabLink key={tab.key} name={name} tab={tab} isOn={tab.key === picked.key} />
      ))}
    </nav>
  );
}

/** How many of the services it may use it did, once IAM has said. */
function UsedStat({ usage }: { usage: Read<RoleUsage> }) {
  const story = usage.data;
  if (!story) {
    return (
      <Stat label="Services it uses">
        <dd>
          —<small>{usage.reading ? "asking IAM…" : "not known"}</small>
        </dd>
      </Stat>
    );
  }
  const allowed = story.used.length + story.unused.length;
  return (
    <Stat label="Services it uses">
      <dd>
        <Counted value={story.used.length} format={whole} />
        <small>{`of the ${allowed} it may`}</small>
      </dd>
      <div class={METER} aria-hidden="true">
        <span class={METER_FILL} style={{ width: `${allowed ? (100 * story.used.length) / allowed : 0}%` }} />
      </div>
    </Stat>
  );
}

function Strip({ page, usage }: { page: Page; usage: Read<RoleUsage> }) {
  const { role, trusted, policies } = page;
  const isOpen = trusted.some((each) => each.tone === "bad");
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Who can use it" tone={isOpen ? "bad" : ""}>
        <dd>
          {isOpen ? "Anyone" : <Counted value={trusted.length} format={whole} />}
          <small>{isOpen ? "" : trusted.length === 1 ? trusted[0]?.words : "named"}</small>
        </dd>
      </Stat>
      <UsedStat usage={usage} />
      <Stat label="Last used">
        <dd>
          {role.last_used ? changedAgo(role.last_used) : "Never"}
          <small>{role.last_used ? role.last_used_region : "in 400 days"}</small>
        </dd>
      </Stat>
      <Stat label="Policies">
        <dd>
          <Counted value={policies.length} format={whole} />
          <small>{`${policies.filter((policy) => policy.kind === "inline").length} written on it`}</small>
        </dd>
      </Stat>
    </dl>
  );
}

function OverviewBody({ page, usage }: { page: Page; usage: Read<RoleUsage> }) {
  const cleanups = usage.data?.findings.filter((finding) => finding.level !== "warn") ?? [];
  return (
    <>
      <VerdictPanel
        verdict={page.verdict}
        asks={asksOf(page.answers)}
        findings={page.findings}
        links={verdictLinks(page)}
      />
      <Strip page={page} usage={usage} />
      <RoleMap page={page} usage={usage.data} isReading={usage.reading} />
      <div class="aa-ov-columns tw:grid tw:grid-cols-[minmax(0,1fr)_320px] tw:gap-5 tw:items-start tw:mt-1">
        <Fixes
          findings={[...page.findings, ...cleanups]}
          passing={page.passing}
          empty={
            page.role.owner === "aws"
              ? "Nothing to fix: AWS looks after this one."
              : "Nothing to fix: the right things can use it, and it can't do too much."
          }
          pageFor={() => null}
          labelFor={() => ""}
          offered={new Set()}
        />
        <RoleSide page={page} />
      </div>
    </>
  );
}

interface TabBodyProps {
  tab: RoleTab;
  page: Page;
  usage: Read<RoleUsage>;
  args: Record<string, string>;
}

function TabBody({ tab, page, usage, args }: TabBodyProps) {
  if (tab.key === PERMISSIONS_TAB) return <PermissionsTab page={page} usage={usage} />;
  if (tab.key === TRUST_TAB) return <TrustTab page={page} />;
  if (tab.key === CHECK_TAB) return <CheckTab page={page} args={args} />;
  if (tab.key === POLICIES_TAB) return <PoliciesTab page={page} />;
  return <OverviewBody page={page} usage={usage} />;
}

function Controls({ page, reading, onRead }: { page: Page | null; reading: boolean; onRead: () => void }) {
  return (
    <div class="aa-ov-controls tw:flex tw:flex-wrap tw:items-center tw:gap-2">
      {page ? (
        <>
          <span class={`${FL_STATUS} aa-tone-${page.status.tone}`}>
            <span class={FL_STATUS_DOT} aria-hidden="true" />
            {page.status.label}
          </span>
          <code class="tw:text-muted tw:text-[.8rem] tw:[overflow-wrap:anywhere]">{page.role.arn}</code>
        </>
      ) : null}
      <span class="tw:ml-auto" />
      {page ? <span class={QUIET}>{`Read ${readAgo(page.read_at)}`}</span> : null}
      <button type="button" class={GHOST} disabled={reading} onClick={onRead}>
        <Icon of={RotateCw} />
        {reading ? "Reading…" : "Read again"}
      </button>
    </div>
  );
}

function Head({ service, name }: { service: Service; name: string }) {
  return (
    <div class={`${HEAD} aa-pagehead`}>
      <p class={CRUMBS}>
        <a href="#/">Services</a>
        {" › "}
        <a href={`#/${service.key}`}>{service.title}</a>
      </p>
      <h1 class={PAGETITLE}>
        <ServiceIcon service={service} />
        <code>{name}</code>
      </h1>
    </div>
  );
}

const NO_ACTIONS = { offered: new Set<string>(), run: () => {} };
const TABS_WITH_USAGE = new Set([OVERVIEW_TAB, PERMISSIONS_TAB]);

/** The page of the role `route` names, on the tab it asks for. */
export function RolePage({ service, route }: { service: Service; route: Route }) {
  const { name, args } = route;
  const tab = roleTabOf(args);
  const [readings, setReadings] = useState(0);
  const again = readings ? `&n=${readings}` : "";
  const read = useRead<Page>(roleAddress(name, "role", readings > 0) + again);
  const page = read.data;
  const needsUsage = Boolean(page) && TABS_WITH_USAGE.has(tab.key);
  const usage = useRead<RoleUsage>(needsUsage ? roleAddress(name, "usage", readings > 0) + again : null);
  return (
    <ActionsContext.Provider value={NO_ACTIONS}>
      <Head service={service} name={page?.role.name ?? name} />
      <TabBar name={name} picked={tab} />
      <div class={`${OV} aa-iam`}>
        <Controls page={page} reading={read.reading} onRead={() => setReadings(readings + 1)} />
        {read.error ? <Trouble>{`Couldn't read ${name}: ${read.error}`}</Trouble> : null}
        {!page && read.reading ? (
          <Waiting service="iam">Reading who can use it, its policies and when it was last used…</Waiting>
        ) : null}
        {page ? (
          <>
            {page.notes.map((note) => (
              <p key={note} class={`${B_NOTE} aa-b-warn`}>
                {note}
              </p>
            ))}
            <TabBody tab={tab} page={page} usage={usage} args={args} />
          </>
        ) : null}
      </div>
    </ActionsContext.Provider>
  );
}
