/**
 * The marks the IAM pages say things with: who can use a role as an icon (a service's own, or a drawing for people,
 * another account, anyone), how much it may do as four steps (read, use, change, everything), and both together as the
 * row of marks a role has in the list.
 */

import { Building2, Fingerprint, GitBranch, Globe, KeyRound, type LucideIcon, User, Users, UserX } from "lucide-preact";
import type { ListedRole, ReachLevel, Trusted } from "../../api/iam";
import { EVERY_SERVICE, levelSteps, serviceCode } from "../../lib/iam";
import { ServiceBadge } from "../agent/parts";
import { Icon } from "../Icon";

const WHO_ICONS: Record<string, LucideIcon> = {
  account: Users,
  "other account": Building2,
  identity: User,
  "sign-in": Fingerprint,
  anyone: Globe,
  deleted: UserX,
};
const TILE = [
  "aa-iam-who tw:inline-grid tw:flex-none tw:place-items-center tw:rounded-[5px] tw:bg-paper-2 tw:text-muted",
  "tw:[&.aa-tone-bad]:bg-bad-soft tw:[&.aa-tone-bad]:text-bad tw:[&.aa-tone-warn]:bg-warn-soft",
  "tw:[&.aa-tone-warn]:text-warn",
].join(" ");
const STEPS = [1, 2, 3, 4];
const DRAWN_SHARE = 0.62;

/** Who can use a role, as an icon. */
export function WhoMark({ trusted, size }: { trusted: Trusted; size: number }) {
  const code = serviceCode(trusted);
  if (code) return <ServiceBadge code={code} size={size} />;
  const drawing = trusted.name.includes("github") ? GitBranch : (WHO_ICONS[trusted.kind] ?? User);
  return (
    <span
      class={`${TILE}${trusted.tone ? ` aa-tone-${trusted.tone}` : ""}`}
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <Icon of={drawing} size={Math.round(size * DRAWN_SHARE)} />
    </span>
  );
}

/** A service a role reaches, as its icon; a key for "every service". */
export function ServiceMark({ prefix, size }: { prefix: string; size: number }) {
  if (prefix !== EVERY_SERVICE) return <ServiceBadge code={prefix} size={size} />;
  return (
    <span class={`${TILE} aa-tone-bad`} style={{ width: `${size}px`, height: `${size}px` }}>
      <Icon of={KeyRound} size={Math.round(size * DRAWN_SHARE)} />
    </span>
  );
}

/** How much a role may do somewhere, as four steps filled from the left: read, use, change, everything. */
export function LevelSteps({ level, isBad = false }: { level: ReachLevel; isBad?: boolean }) {
  const filled = levelSteps(level);
  return (
    <span class="aa-iam-steps tw:flex tw:gap-0.5 tw:w-full" aria-hidden="true">
      {STEPS.map((step) => (
        <i
          key={step}
          class={`tw:flex-1 tw:h-[3px] tw:rounded-[2px] ${step > filled ? "tw:bg-line-2" : isBad ? "tw:bg-bad" : "tw:bg-accent"}`}
        />
      ))}
    </span>
  );
}

const MOST_MARKS = 7;

/** What a role can do, as a mark per service with its steps under it. */
export function ReachMarks({ role }: { role: ListedRole }) {
  if (role.is_partly_read) return <span class="tw:truncate tw:text-[.86rem]">{role.policies.join(", ")}</span>;
  const [first] = role.reach;
  if (!first) return <span class="tw:text-[.86rem] tw:text-muted">nothing</span>;
  if (first.prefix === EVERY_SERVICE) {
    return (
      <span class="tw:flex tw:items-center tw:gap-2 tw:text-[.86rem]">
        <ServiceMark prefix={first.prefix} size={22} />
        {role.can}
      </span>
    );
  }
  const more = role.reach.length - MOST_MARKS;
  return (
    <span class="aa-iam-marks tw:flex tw:items-center tw:gap-2" title={role.can}>
      {role.reach.slice(0, MOST_MARKS).map((reach) => (
        <span key={reach.prefix} class="tw:inline-flex tw:flex-col tw:gap-1 tw:w-[22px]">
          <ServiceMark prefix={reach.prefix} size={22} />
          <LevelSteps level={reach.level} isBad={reach.level === "everything" && reach.is_everywhere} />
          <span class="tw:sr-only">{`${reach.level} ${reach.title}`}</span>
        </span>
      ))}
      {more > 0 ? <span class="tw:text-[.8rem] tw:text-muted">{`+${more}`}</span> : null}
    </span>
  );
}
