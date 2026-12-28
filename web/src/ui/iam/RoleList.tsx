/**
 * The account's IAM roles (#/iam), read in two steps so the list shows at once and fills in (the roles, then what AWS's
 * own policies allow), each step's answer the whole list as far as it's read. The map on top
 * places every role by who can get in and how much they can do then, and a cell of it narrows the list. Then a line each:
 * its name with what's wrong, who can use it, a mark per service it reaches and when it was last used, what's worth a
 * look first. The roles AWS's services look after wait in a view of their own. The ECS list (ecs/EcsList.tsx) is its model.
 */

import { Check, CircleAlert, RotateCw, X } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../../api/client";
import type { ListedRole, RoleListing as Listing, RoleListStep } from "../../api/iam";
import type { Service } from "../../api/types";
import { Prose } from "../../blocks/actions";
import { changedAgo, readAgo } from "../../lib/ago";
import { rolePage } from "../../lib/iam";
import {
  chipCounts,
  emptyWords,
  FIRST_CHIP,
  FIRST_SORT,
  isAwsOwn,
  isWorthALook,
  listAddress,
  nextSorting,
  nextStep,
  offeredChips,
  type Place,
  placeWords,
  type RoleSortColumn,
  type RoleSorting,
  roleGroups,
  shownRoles,
  stepLines,
  tookWords,
  usersWords,
} from "../../lib/iamList";
import { askable, listSays } from "../../lib/onScreen";
import { useSays } from "../agent/onScreen";
import { Crumbs } from "../bits";
import { Icon } from "../Icon";
import {
  FL,
  FL_AGAIN,
  FL_COL,
  FL_EMPTY,
  FL_LINE,
  FL_OPEN,
  FL_ROWS,
  FL_SEARCH,
  FL_STATUS,
  FL_STATUS_DOT,
  FL_STEP,
  FL_STEP_DOT,
  FL_STEPS,
  FL_TABLE,
  FL_TOP,
  FL_VIEWS,
  FL_WHO,
  SKEL,
} from "../listLook";
import { B_NOTE, GHOST, HEAD, RISE, SEG, SHEEN, SHINE, SPIN, SR } from "../look";
import { Trouble } from "../nim/Said";
import { Puzzled } from "../scenes/Scene";
import { useArrival } from "../useArrival";
import { ReachMarks, WhoMark } from "./marks";
import { RiskMap } from "./RiskMap";

/** The list read this session, kept so coming back to the page shows it at once. */
let kept: Listing | null = null;

/** The list's four columns: the role with what's wrong, who can use it, what it can do and its last use. */
const RL_GRID =
  "tw:grid tw:items-center tw:gap-5 tw:px-4.5 tw:text-[.9rem] tw:grid-cols-[minmax(0,1.3fr)_minmax(0,.8fr)_minmax(0,1fr)_6.5em]";
const RL_HEAD = `aa-rl-head ${RL_GRID} tw:py-2.5 tw:border-b tw:border-b-line`;
const RL_ROW = [
  `aa-rl-row ${RL_GRID} tw:relative tw:min-h-14 tw:py-2 tw:leading-tight tw:border-t tw:border-t-line`,
  "tw:first:border-t-0 tw:[transition:background_.12s] tw:hover:bg-paper tw:[&:hover_.aa-rl-name]:text-accent",
  "tw:[&_>_:not(.aa-fl-open)]:pointer-events-none",
].join(" ");
const RL_WHY = "tw:block tw:mt-1 tw:truncate tw:text-[.8rem] tw:text-muted";
const RL_GROUP = [
  "aa-rl-group tw:m-0 tw:py-2 tw:px-4.5 tw:bg-paper tw:border-t tw:border-t-line tw:text-[.72rem] tw:font-semibold",
  "tw:text-muted",
].join(" ");
const RL_FOOT = "aa-rl-foot tw:m-0 tw:text-[.8rem] tw:text-muted";
const LEFT = "tw:[&]:text-left";

const COLUMNS: { column: RoleSortColumn; label: string; title: string }[] = [
  { column: "name", label: "Role", title: "Sort by name" },
  { column: "users", label: "Who can use it", title: "Sort by who can use it" },
  { column: "can", label: "What it can do", title: "Sort by what it can do" },
  { column: "used", label: "Last used", title: "Sort by when anything last used it" },
];

interface Reading {
  listing: Listing | null;
  /** The step being read, or null once every step is (or one failed). */
  step: RoleListStep | null;
  error: string;
  took: Partial<Record<RoleListStep, number>>;
}

/** The list, read step by step: each answer replaces the one before, and is kept for the session. */
function useRoles(refreshed: number): Reading {
  const [reading, setReading] = useState<Reading>({ listing: kept, step: "list", error: "", took: {} });
  useEffect(() => {
    let isCurrent = true;
    const refresh = refreshed > 0;
    const read = async () => {
      let listing = kept;
      let step: RoleListStep | null = listing && !refresh ? nextStep(listing) : "list";
      let took: Partial<Record<RoleListStep, number>> = {};
      setReading({ listing, step, error: "", took });
      while (step && isCurrent) {
        const started = Date.now();
        try {
          listing = await api<Listing>(listAddress(step, refresh && step === "list"));
        } catch (problem) {
          const error = problem instanceof Error ? problem.message : String(problem);
          if (isCurrent) setReading({ listing, step, error, took });
          return;
        }
        if (!isCurrent) return;
        kept = listing;
        took = { ...took, [step]: Date.now() - started };
        step = nextStep(listing);
        setReading({ listing, step, error: "", took });
      }
    };
    read();
    return () => {
      isCurrent = false;
    };
  }, [refreshed]);
  return reading;
}

function count(value: number, word: string): string {
  return `${value.toLocaleString("en-US")} ${word}${value === 1 ? "" : "s"}`;
}

function StepMark({ state }: { state: string }) {
  if (state === "done") return <Icon of={Check} />;
  if (state === "failed") return <Icon of={CircleAlert} />;
  if (state === "reading") return <span class={SPIN} aria-hidden="true" />;
  return <span class={FL_STEP_DOT} aria-hidden="true" />;
}

/** The two steps the list is read in, each read, being read or still to come. */
function Steps({ reading }: { reading: Reading }) {
  return (
    <ol class={FL_STEPS} aria-label="Reading the list">
      {stepLines(reading.listing?.steps ?? [], reading.step, Boolean(reading.error)).map((line) => {
        const spent = reading.took[line.step];
        return (
          <li key={line.step} class={`${FL_STEP} aa-fl-step-${line.state}`} title={line.title}>
            <StepMark state={line.state} />
            <span class={line.state === "reading" ? SHINE : undefined}>{line.label}</span>
            {spent === undefined ? null : <span class="tw:text-muted tw:text-[.72rem]">{tookWords(spent)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function StatusLine({ reading }: { reading: Reading }) {
  const { listing, step } = reading;
  if (step) return <Steps reading={reading} />;
  if (!listing) return null;
  const yours = listing.roles.filter((role) => !isAwsOwn(role));
  const worth = yours.filter(isWorthALook).length;
  return (
    <p class={FL_LINE}>
      <span>
        <b class="tw:text-ink tw:font-medium">{count(yours.length, "role")}</b>
        {` in account ${listing.account || "(none read)"}`}
      </span>
      {worth ? <span class="tw:text-bad tw:font-medium">{`${worth} worth a look`}</span> : <span>nothing to fix</span>}
      <span>IAM is free, and the same in every region</span>
    </p>
  );
}

const SKELETON_ROWS = 8;

/** Rows drawn while the first list is read, the shape of the table to come. */
function SkeletonTable() {
  return (
    <div class={`${FL_TABLE} aa-fl-skeleton`} aria-hidden="true">
      <div class={RL_HEAD}>
        {COLUMNS.map(({ column, label }) => (
          <span key={column} class={`${FL_COL} ${LEFT}`}>
            {label}
          </span>
        ))}
      </div>
      <ul class={FL_ROWS}>
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
          <li key={row} class={RL_ROW}>
            {COLUMNS.map(({ column }) => (
              <span key={column} class={`${SKEL} ${SHEEN}`} />
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ViewsProps {
  roles: ListedRole[];
  chip: string;
  text: string;
  onChip: (key: string) => void;
  onText: (text: string) => void;
}

function SearchAndViews({ roles, chip, text, onChip, onText }: ViewsProps) {
  const counts = chipCounts(roles);
  return (
    <div class={FL_SEARCH}>
      <label class={SR} for="aa-rl-find">
        Search the roles
      </label>
      <input
        id="aa-rl-find"
        type="search"
        value={text}
        spellcheck={false}
        placeholder="Find a role: its name or ARN, who uses it, a service, a policy…"
        onInput={(event) => onText(event.currentTarget.value)}
      />
      <fieldset class={`${SEG} ${FL_VIEWS}`} aria-label="Show">
        {offeredChips(counts, chip).map((each) => (
          <button
            key={each.key}
            type="button"
            class={each.key === chip ? "aa-on" : ""}
            aria-pressed={each.key === chip}
            onClick={() => onChip(each.key)}
          >
            {each.label}
            <span
              class={`aa-fl-view-count tw:text-[.75rem] tw:[font-variant-numeric:tabular-nums] ${each.tone === "bad" ? "tw:text-bad" : "tw:text-muted"}`}
            >
              {counts[each.key] ?? 0}
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  );
}

function Header({ sorting, onSort }: { sorting: RoleSorting; onSort: (column: RoleSortColumn) => void }) {
  return (
    <div class={RL_HEAD}>
      {COLUMNS.map(({ column, label, title }) => {
        const isSorted = sorting.column === column;
        const arrow = sorting.descending ? "↓" : "↑";
        return (
          <button
            key={column}
            type="button"
            class={`${FL_COL} ${LEFT}${isSorted ? " aa-on" : ""}`}
            aria-pressed={isSorted}
            title={title}
            onClick={() => onSort(column)}
          >
            {isSorted ? `${arrow} ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

function Who({ item }: { item: ListedRole }) {
  const isQuiet = item.status === "Fine";
  return (
    <span class={FL_WHO}>
      <span class="tw:flex tw:items-center tw:gap-2.5 tw:min-w-0">
        <span
          class="aa-rl-name tw:font-mono tw:font-semibold tw:[font-variant-ligatures:none] tw:truncate"
          title={item.name}
        >
          {item.name}
        </span>
        {isQuiet ? null : (
          <span class={`${FL_STATUS} aa-tone-${item.tone} tw:flex-none`}>
            <span class={FL_STATUS_DOT} aria-hidden="true" />
            {item.status}
          </span>
        )}
      </span>
      {item.why ? <span class={RL_WHY}>{item.why}</span> : null}
    </span>
  );
}

interface RowProps {
  item: ListedRole;
  /** Whether AWS's own policies have been read, or tried: until then a role with one may do more than its line says. */
  hasPolicies: boolean;
  /** Where it rises from among the rows taking the skeleton's place, or null when it's simply there. */
  arrivingAt: number | null;
}

function Row({ item, hasPolicies, arrivingAt }: RowProps) {
  const isWaiting = item.is_partly_read && !hasPolicies && !isAwsOwn(item);
  return (
    <li
      {...askable("role", item.name)}
      class={`${RL_ROW}${arrivingAt === null ? "" : ` ${RISE}`}`}
      style={arrivingAt === null ? undefined : { "--aa-row": arrivingAt }}
    >
      <a class={FL_OPEN} href={rolePage(item.name)}>
        <span class={SR}>{`${item.name}: ${item.status}`}</span>
      </a>
      <Who item={item} />
      <span class="tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:text-[.86rem]">
        {item.trusted[0] ? <WhoMark trusted={item.trusted[0]} size={20} /> : null}
        <span class="tw:truncate">{usersWords(item)}</span>
      </span>
      {isWaiting ? <span class={`${SKEL} ${SHEEN}`} /> : <ReachMarks role={item} />}
      <span class={`tw:text-[.86rem]${item.last_used ? "" : " tw:text-muted"}`}>
        {item.last_used ? changedAgo(item.last_used) : "never"}
      </span>
    </li>
  );
}

function Notes({ listing }: { listing: Listing }) {
  return (
    <>
      {listing.notes.map((note) => (
        <p key={note.message} class={`${B_NOTE} aa-b-${note.level}`}>
          <Prose parts={note.parts} />
        </p>
      ))}
    </>
  );
}

function RoleTable({ listing }: { listing: Listing }) {
  const [text, setText] = useState("");
  const [chip, setChip] = useState(FIRST_CHIP);
  const [sorting, setSorting] = useState<RoleSorting>(FIRST_SORT);
  const [place, setPlace] = useState<Place | null>(null);
  const isArriving = useArrival(true);
  const { roles } = listing;
  const shown = useMemo(() => shownRoles(roles, { chip, text, sorting, place }), [roles, chip, text, sorting, place]);
  useSays(listSays(roles, "roles"));
  const groups = roleGroups(shown, sorting);
  const hasPolicies = listing.steps.includes("policies");
  if (!roles.length) return <div class={FL_EMPTY}>{emptyWords(listing, "")}</div>;
  return (
    <>
      <RiskMap roles={roles} picked={place} onPick={setPlace} />
      <SearchAndViews roles={roles} chip={chip} text={text} onChip={setChip} onText={setText} />
      {place ? (
        <p class="aa-rl-place tw:flex tw:items-center tw:gap-2 tw:m-0 tw:text-[.88rem]">
          {"Only "}
          <b class="tw:font-semibold">{placeWords(place)}</b>
          <button type="button" class={GHOST} onClick={() => setPlace(null)}>
            <Icon of={X} />
            Show every role
          </button>
        </p>
      ) : null}
      {shown.length ? (
        <div class={FL_TABLE}>
          <Header sorting={sorting} onSort={(column) => setSorting(nextSorting(sorting, column))} />
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label || "Roles"}>
              {group.label ? <h2 class={RL_GROUP}>{`${group.label} · ${group.roles.length}`}</h2> : null}
              <ul class={FL_ROWS}>
                {group.roles.map((item, position) => (
                  <Row key={item.arn} item={item} hasPolicies={hasPolicies} arrivingAt={isArriving ? position : null} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div class={FL_EMPTY}>
          <Puzzled service="iam">{emptyWords(listing, text)}</Puzzled>
        </div>
      )}
      <p class={RL_FOOT}>
        {`Read ${readAgo(listing.read_at)}. A click opens the role's page. IAM keeps 400 days of when a role was used.`}
      </p>
    </>
  );
}

export function RoleList({ service }: { service: Service; args: Record<string, string> }) {
  const [refreshed, setRefreshed] = useState(0);
  const reading = useRoles(refreshed);
  const { listing, error } = reading;
  const isReading = Boolean(reading.step) && !error;
  return (
    <div class={FL}>
      <div class={FL_TOP}>
        <div class={HEAD}>
          <Crumbs service={service} group="Roles" />
          <h1>IAM roles</h1>
          <StatusLine reading={reading} />
        </div>
        <button
          type="button"
          class={`${GHOST} ${FL_AGAIN}${isReading ? " aa-on" : ""}`}
          disabled={isReading}
          onClick={() => setRefreshed(refreshed + 1)}
        >
          <Icon of={RotateCw} />
          {isReading ? "Reading" : "Read again"}
        </button>
      </div>
      {error ? <Trouble>{`Couldn't read ${listing ? "all of it" : "the roles"}: ${error}`}</Trouble> : null}
      {!listing && isReading ? <SkeletonTable /> : null}
      {listing ? (
        <>
          <Notes listing={listing} />
          <RoleTable listing={listing} />
        </>
      ) : null}
    </div>
  );
}
