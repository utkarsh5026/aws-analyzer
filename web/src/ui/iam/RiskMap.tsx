/**
 * The account's roles on one map: who can get in from left to right, how much they can do then from bottom to top, so
 * the roles to close first are in the top right corner, where it's reddest. A role's name opens it, and a cell's count
 * narrows the list under the map to its roles.
 */

import { ArrowRight } from "lucide-preact";
import { Fragment } from "preact";
import type { ListedRole } from "../../api/iam";
import { Prose } from "../../blocks/actions";
import { rolePage } from "../../lib/iam";
import { EXPOSURES, heatOf, isAwsOwn, leadingRole, type Place, POWERS, placeWords, rolesAt } from "../../lib/iamList";
import { Icon } from "../Icon";
import { OV_ENTER, OV_PANEL, OV_PANEL_HEAD } from "../look";
import { BUTTON } from "../overview/Parts";
import { WhoMark } from "./marks";

const GRID = [
  "aa-iam-risk-grid tw:grid tw:gap-1.5 tw:mt-2.5",
  "tw:grid-cols-[8.5em_minmax(0,1.7fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)]",
].join(" ");
const CELL = [
  "aa-iam-cell tw:relative tw:flex tw:flex-wrap tw:content-start tw:gap-1.5 tw:min-h-[62px] tw:p-2 tw:pr-9",
  "tw:rounded-lg tw:[&.aa-on]:[outline:2px_solid_var(--accent)] tw:[&.aa-on]:[outline-offset:-1px]",
].join(" ");
const ROLE = [
  "aa-iam-chip tw:inline-flex tw:items-center tw:gap-1.5 tw:max-w-full tw:h-7 tw:py-0 tw:pr-2.5 tw:pl-1 tw:rounded-md",
  "tw:bg-surface tw:border tw:border-line-2 tw:text-ink tw:no-underline tw:font-mono tw:text-[.76rem]",
  "tw:[font-variant-ligatures:none] tw:hover:border-accent tw:hover:text-accent",
  "tw:[&.aa-tone-bad]:border-bad tw:[&.aa-tone-warn]:border-warn-ring tw:[&.aa-unused]:border-dashed",
  "tw:[&.aa-unused]:text-muted",
].join(" ");
const COUNT = [
  "aa-iam-count tw:absolute tw:top-2 tw:right-2 tw:min-w-6 tw:h-6 tw:px-1.5 tw:border-0 tw:rounded-md tw:bg-transparent",
  "tw:text-[.78rem] tw:font-sans tw:font-semibold tw:text-muted tw:cursor-pointer tw:hover:bg-surface",
  "tw:hover:text-accent",
].join(" ");
const MORE =
  "tw:h-7 tw:px-1.5 tw:border-0 tw:bg-transparent tw:text-[.78rem] tw:text-accent tw:font-sans tw:cursor-pointer";
const HEAD = "tw:block tw:text-[.84rem] tw:font-semibold tw:leading-tight";
const ABOUT = "tw:block tw:mt-0.5 tw:text-[.74rem] tw:leading-snug tw:text-muted";
const LEAD = "aa-iam-lead tw:m-0 tw:text-[1.08rem] tw:font-semibold tw:leading-snug";
const MOST_IN_CELL = 6;

function isSame(one: Place, other: Place | null): boolean {
  return one.exposure === other?.exposure && one.power === other.power;
}

function Role({ role }: { role: ListedRole }) {
  const [first] = role.trusted;
  const looks = `${role.tone ? ` aa-tone-${role.tone}` : ""}${role.is_unused ? " aa-unused" : ""}`;
  return (
    <a class={`${ROLE}${looks}`} href={rolePage(role.name)} title={`${role.name}: ${role.why || role.can}`}>
      {first ? <WhoMark trusted={first} size={18} /> : null}
      <span class="tw:truncate">{role.name}</span>
    </a>
  );
}

/** The answer the map gives, in a sentence: the role to close first and why, or that none needs it. */
function Lead({ roles }: { roles: ListedRole[] }) {
  const leading = leadingRole(roles);
  const warning = leading?.findings.find((finding) => finding.level === "warn");
  if (!leading || !warning) {
    return <p class={LEAD}>No role is open to people it shouldn't be, or can do more than it should.</p>;
  }
  return (
    <div class="tw:flex tw:items-center tw:gap-4">
      <p class={LEAD}>
        {"Close "}
        <code class="tw:text-[1rem]">{leading.name}</code>
        {" first. "}
        <span class="tw:font-normal">
          <Prose parts={warning.headline} />
          {leading.can ? `, and it can ${leading.can.replace(/^anything$/, "do anything")}.` : "."}
        </span>
      </p>
      <a class={`${BUTTON} aa-primary tw:flex-none tw:ml-auto`} href={rolePage(leading.name)}>
        See how
        <Icon of={ArrowRight} size={14} />
      </a>
    </div>
  );
}

interface MapProps {
  roles: ListedRole[];
  picked: Place | null;
  onPick: (place: Place | null) => void;
}

function Cell({ roles, place, picked, onPick }: MapProps & { place: Place }) {
  const here = rolesAt(roles, place);
  const isPicked = isSame(place, picked);
  const pick = () => onPick(isPicked ? null : place);
  const background = `color-mix(in srgb, var(--bad) ${heatOf(place, !here.length)}%, var(--paper))`;
  return (
    <div class={`${CELL}${isPicked ? " aa-on" : ""}`} style={{ background }} data-place={placeWords(place)}>
      {here.slice(0, MOST_IN_CELL).map((role) => (
        <Role key={role.arn} role={role} />
      ))}
      {here.length > MOST_IN_CELL ? (
        <button type="button" class={MORE} onClick={pick}>{`and ${here.length - MOST_IN_CELL} more`}</button>
      ) : null}
      {here.length ? (
        <button
          type="button"
          class={COUNT}
          aria-pressed={isPicked}
          aria-label={`${placeWords(place)}, ${here.length}: show them in the list`}
          title="Show them in the list"
          onClick={pick}
        >
          {here.length}
        </button>
      ) : null}
    </div>
  );
}

export function RiskMap(props: MapProps) {
  const nobody = props.roles.filter((role) => role.exposure === "nobody" && !isAwsOwn(role)).length;
  return (
    <section class={`${OV_PANEL} aa-iam-risk ${OV_ENTER}`} aria-label="Who can get in, and how much they can do">
      <Lead roles={props.roles} />
      <div class={`${OV_PANEL_HEAD} tw:mt-4 tw:pt-3 tw:border-t tw:border-t-line`}>
        <h2>Who can get in, and how much they can do</h2>
        <span>
          {nobody ? `${nobody} that nobody can use ${nobody === 1 ? "isn't" : "aren't"} here · ` : ""}
          the redder, the sooner to close
        </span>
      </div>
      <div class={GRID}>
        <span />
        {EXPOSURES.map(({ key, label, about }) => (
          <span key={key} class="tw:px-2 tw:pb-1">
            <span class={HEAD}>{label}</span>
            <span class={ABOUT}>{about}</span>
          </span>
        ))}
        {POWERS.map(({ key: power, label, about }) => (
          <Fragment key={power}>
            <span class="tw:self-center tw:pr-2">
              <span class={HEAD}>{label}</span>
              <span class={ABOUT}>{about}</span>
            </span>
            {EXPOSURES.map(({ key: exposure }) => (
              <Cell key={`${power}-${exposure}`} {...props} place={{ exposure, power }} />
            ))}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
