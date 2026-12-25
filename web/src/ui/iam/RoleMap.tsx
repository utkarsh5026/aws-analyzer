/**
 * The picture a role's Overview tells its story with, read as a key: who holds it on the left, each with what it has to
 * prove, the role in the middle, and what it opens on the right, a tile per service with how much it may do there, on
 * what, and when it last did. A tile it hasn't used in 90 days is dashed: that's what to take away. A role that may do
 * anything shows that first, then the services it really uses.
 */

import { Lock } from "lucide-preact";
import type { RolePage, RoleUsage, ServiceReach, ServiceUse, Trusted } from "../../api/iam";
import { changedAgo } from "../../lib/ago";
import {
  EVERY_SERVICE,
  firstOf,
  isUnlimited,
  isUnused,
  MOST_TILES,
  MOST_USERS,
  PERMISSIONS_TAB,
  reallyUsed,
  rolePage,
  sessionWords,
  TRUST_TAB,
  usedWords,
  whereWords,
  wirePath,
} from "../../lib/iam";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD, SHINE } from "../look";
import { CENTER, NODE_KIND } from "../overview/Parts";
import { LevelSteps, ServiceMark, WhoMark } from "./marks";

const USER_HEIGHT = 58;
const GAP = 8;
const WIRE_WIDTH = 56;
const LEAST_HEIGHT = 96;

const GRID = [
  "aa-iam-map-grid tw:grid tw:items-center tw:mt-3",
  "tw:grid-cols-[minmax(0,15rem)_56px_minmax(0,12rem)_32px_minmax(0,1fr)]",
].join(" ");
const USER = [
  "aa-iam-user tw:flex tw:items-center tw:gap-2.5 tw:h-[58px] tw:px-3 tw:border tw:border-line-2 tw:rounded-lg",
  "tw:bg-paper tw:min-w-0 tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft",
  "tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-tone-warn]:bg-warn-soft",
].join(" ");
const OPENS =
  "aa-iam-opens tw:grid tw:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] tw:gap-2 tw:m-0 tw:p-0 tw:list-none";
const TILE = [
  "aa-iam-tile tw:grid tw:grid-cols-[30px_minmax(0,1fr)] tw:gap-x-2.5 tw:gap-y-2 tw:py-2.5 tw:px-3 tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-paper tw:min-w-0 tw:text-[.84rem]",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-idle]:border-dashed tw:[&.aa-idle]:bg-surface",
].join(" ");
const SMALL = "tw:block tw:truncate tw:text-[.76rem] tw:text-muted";
const COLUMN = "tw:flex tw:flex-col tw:gap-2 tw:m-0 tw:p-0 tw:list-none tw:min-w-0";

const WIRE_COLOURS: Record<string, string> = { bad: "var(--bad)", warn: "var(--warn)" };
const WIRE_COLOUR = "color-mix(in srgb, var(--accent) 60%, var(--line-2))";
const DRAWS = "tw:motion-safe:[animation:aa-draw_.9s_ease-out_.3s_both]";

function User({ trusted }: { trusted: Trusted }) {
  const proof = trusted.only[0];
  return (
    <li class={`${USER}${trusted.tone ? ` aa-tone-${trusted.tone}` : ""}`} title={trusted.means}>
      <WhoMark trusted={trusted} size={28} />
      <span class="tw:min-w-0">
        <span class="tw:block tw:truncate tw:text-[.88rem] tw:font-medium">{trusted.words}</span>
        {proof ? (
          <span class={`${SMALL} tw:flex! tw:items-center tw:gap-1`} title={trusted.only.join("\n")}>
            <Icon of={Lock} size={11} />
            <span class="tw:truncate">{proof}</span>
          </span>
        ) : null}
      </span>
    </li>
  );
}

function userMiddle(index: number, count: number, height: number): number {
  const top = (height - (count * (USER_HEIGHT + GAP) - GAP)) / 2;
  return top + index * (USER_HEIGHT + GAP) + USER_HEIGHT / 2;
}

/** The wires from who can use it to the role. */
function Holds({ users }: { users: Trusted[] }) {
  const height = Math.max(users.length * (USER_HEIGHT + GAP) - GAP, LEAST_HEIGHT);
  return (
    <svg width={WIRE_WIDTH} height={height} class="tw:block" aria-hidden="true">
      {users.map((user, index) => (
        <path
          key={index}
          d={wirePath(userMiddle(index, users.length, height), height / 2, WIRE_WIDTH)}
          pathLength={1}
          fill="none"
          stroke={WIRE_COLOURS[user.tone] ?? WIRE_COLOUR}
          stroke-width={user.tone === "bad" ? 2.4 : 1.8}
          stroke-dasharray="1"
          class={DRAWS}
        />
      ))}
    </svg>
  );
}

function Tile({ reach, usage }: { reach: ServiceReach; usage: RoleUsage | null }) {
  const isBad = isUnlimited(reach);
  const isIdle = isUnused(reach.prefix, usage);
  const used = usedWords(reach.prefix, usage);
  const isEvery = reach.prefix === EVERY_SERVICE;
  return (
    <li class={`${TILE}${isBad ? " aa-tone-bad" : ""}${isIdle ? " aa-idle" : ""}${isEvery ? " tw:col-span-full" : ""}`}>
      <ServiceMark prefix={reach.prefix} size={30} />
      <span class="tw:min-w-0">
        <span class="tw:flex tw:items-baseline tw:justify-between tw:gap-2">
          <span class="tw:truncate tw:font-semibold">{reach.title}</span>
          <span class={`tw:flex-none tw:text-[.78rem] tw:font-medium ${isBad ? "tw:text-bad" : "tw:text-accent"}`}>
            {reach.level}
          </span>
        </span>
        <span class={SMALL} title={reach.where.join("\n")}>
          {whereWords(reach)}
        </span>
      </span>
      <span class="tw:col-span-full tw:flex tw:items-center tw:gap-3">
        <LevelSteps level={reach.level} isBad={isBad} />
        {used ? (
          <span class={`tw:flex-none tw:text-[.74rem] ${isIdle ? "tw:text-warn" : "tw:text-muted"}`}>
            {used === "never" ? "never used" : `used ${used}`}
          </span>
        ) : null}
      </span>
    </li>
  );
}

function UsedTile({ use }: { use: ServiceUse }) {
  return (
    <li class={TILE}>
      <ServiceMark prefix={use.prefix} size={30} />
      <span class="tw:min-w-0">
        <span class="tw:block tw:truncate tw:font-semibold">{use.name}</span>
        <span class={SMALL}>{`really used ${changedAgo(use.last_used)}`}</span>
      </span>
    </li>
  );
}

/** What the role opens: its tiles, and how many more there are. */
function Opens({ page, usage }: { page: RolePage; usage: RoleUsage | null }) {
  const { shown, more } = firstOf(page.reach, MOST_TILES);
  if (!shown.length) return <p class="tw:m-0 tw:text-muted">No policy is on it, so it opens nothing.</p>;
  return (
    <div class="tw:min-w-0">
      <ul class={OPENS} aria-label="What it can do">
        {shown.map((reach) => (
          <Tile key={reach.prefix} reach={reach} usage={usage} />
        ))}
        {reallyUsed(page, usage).map((use) => (
          <UsedTile key={use.prefix} use={use} />
        ))}
      </ul>
      {more ? (
        <a class="tw:inline-block tw:mt-2 tw:text-[.84rem]" href={rolePage(page.role.name, PERMISSIONS_TAB)}>
          {`and ${more} more services`}
        </a>
      ) : null}
    </div>
  );
}

/** Who can use the role and what it opens. `usage` is null until IAM has written which services it used. */
export function RoleMap({ page, usage, isReading }: { page: RolePage; usage: RoleUsage | null; isReading: boolean }) {
  const { name, max_session: session } = page.role;
  const users = firstOf(page.trusted, MOST_USERS);
  return (
    <section class={`${OV_PANEL} aa-iam-map ${OV_ENTER}`} style={{ "--aa-step": 2 }} aria-label="Who uses it, for what">
      <div class={OV_PANEL_HEAD}>
        <h2>Who holds this key, and what it opens</h2>
        <span class={isReading ? SHINE : undefined}>
          {isReading ? "Asking IAM which services it used…" : "dashed: allowed, and not used in 90 days"}
        </span>
      </div>
      <div class={GRID}>
        {users.shown.length ? (
          <ul class={COLUMN} aria-label="Who can use it">
            {users.shown.map((trusted, index) => (
              <User key={`${trusted.name}-${index}`} trusted={trusted} />
            ))}
          </ul>
        ) : (
          <p class="tw:m-0 tw:text-muted tw:text-[.86rem]">Nobody: its trust policy lets nothing in.</p>
        )}
        <Holds users={users.shown} />
        <div class={CENTER}>
          <span class={NODE_KIND}>This role</span>
          <code class="tw:text-[.84rem] tw:font-semibold tw:[overflow-wrap:anywhere]">{name}</code>
          {session ? <small class="tw:mt-1 tw:text-muted">{`up to ${sessionWords(session)} at a time`}</small> : null}
        </div>
        <span class="tw:h-0.5" style={{ background: WIRE_COLOUR }} aria-hidden="true" />
        <Opens page={page} usage={usage} />
      </div>
      {users.more ? (
        <a class="tw:inline-block tw:mt-2 tw:text-[.84rem]" href={rolePage(name, TRUST_TAB)}>
          {`and ${users.more} more can use it`}
        </a>
      ) : null}
    </section>
  );
}
