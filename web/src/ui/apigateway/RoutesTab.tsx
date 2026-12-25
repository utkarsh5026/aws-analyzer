/**
 * The Routes tab of an API's page (GET /api/apigateway/api-tabs/routes/<api>, server/api_tabs.py): the verdict, a
 * strip (routes, the ones open to anyone, the authorizers, the backends, how long API Gateway waits), then every route
 * as a tree of its paths, each line saying who may call it and where it goes with its traffic, a click opening it to
 * the sentence that says it and the command that calls it; beside them who may call (each authorizer and the routes it
 * guards) and what the routes reach; then what to fix and the checks that passed. Not windowed: routes are settings.
 */

import { ArrowRight, Box, ChevronDown, Database, Folder, Globe, Link2, Lock, ShieldCheck, Unlock } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Guard, RouteCard, RoutesTab as Tab } from "../../api/apiTabs";
import { apiPage, countWords, msWords, routeNumbersWords } from "../../lib/apiPage";
import { routeTree, type TreeLine } from "../../lib/apiTabs";
import { pageRoute } from "../../lib/route";
import { Icon } from "../Icon";
import { OV_ENTER } from "../look";
import { STRIP, Stat, VerdictPanel } from "../overview/Parts";
import {
  Command,
  PANEL,
  PANEL_HEAD,
  Passing,
  ReadAgain,
  SIDE_COLUMNS,
  TabFixes,
  type TabPlace,
  TabState,
  Unread,
  useReadings,
  useTab,
} from "./TabParts";

const INDENT = 20;

const LINE = [
  "aa-ag-route tw:grid tw:grid-cols-[64px_minmax(0,1fr)_18px_minmax(0,1fr)_auto_16px] tw:gap-3 tw:items-center",
  "tw:w-full tw:my-1.5 tw:py-2.5 tw:px-3.5 tw:border tw:border-line tw:rounded-[10px] tw:bg-surface tw:text-left",
  "tw:text-ink tw:[font:inherit] tw:cursor-pointer tw:hover:border-line-2 tw:hover:bg-paper",
  "tw:[&.aa-bad]:[background:color-mix(in_srgb,var(--bad)_5%,var(--surface))]",
  "tw:aria-expanded:rounded-b-none tw:aria-expanded:mb-0",
  "tw:aria-expanded:[border-color:color-mix(in_srgb,var(--accent)_40%,var(--line))]",
].join(" ");
const METHOD = [
  "aa-ag-method tw:justify-self-start tw:py-px tw:px-2 tw:rounded-md tw:font-mono tw:text-[.72rem] tw:font-semibold",
  "tw:bg-paper-2 tw:text-muted",
].join(" ");
const BADGE = "tw:grid tw:place-items-center tw:flex-none tw:w-7 tw:h-7 tw:rounded-[7px] tw:bg-paper-2 tw:text-muted";
const LAMBDA_BADGE = "tw:[background:color-mix(in_srgb,var(--accent)_14%,var(--surface))] tw:text-accent-deep";
const OPENED = [
  "aa-ag-route-open tw:mb-2.5 tw:py-3.5 tw:px-4 tw:border tw:border-t-0 tw:border-line tw:rounded-b-[10px]",
  "tw:bg-paper tw:[&_p]:mt-0 tw:[&_p]:mb-2 tw:[&_p]:leading-normal",
].join(" ");
const PATH = "tw:flex tw:items-center tw:gap-2 tw:pt-2.5 tw:pb-1 tw:font-mono tw:text-[.84rem] tw:text-muted";
const SIDE_LINE = [
  "tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-3 tw:items-start tw:py-2.5 tw:border-t tw:border-line",
  "tw:first-of-type:border-t-0 tw:first-of-type:pt-0",
].join(" ");
const GUARD_BADGE =
  "tw:grid tw:place-items-center tw:w-[30px] tw:h-[30px] tw:rounded-lg tw:bg-accent-soft tw:text-accent";
const ROUTE_TAG = "tw:font-mono tw:text-[.7rem] tw:py-px tw:px-1.5 tw:rounded tw:bg-paper-2 tw:text-muted";

function backendIcon(kind: string) {
  if (kind === "AWS service") return Database;
  if (kind === "HTTP" || kind === "VPC link") return Link2;
  return Box;
}

function BackendBadge({ kind }: { kind: string }) {
  if (kind === "Lambda") {
    return (
      <span class={`${BADGE} ${LAMBDA_BADGE} tw:font-semibold`} aria-hidden="true">
        λ
      </span>
    );
  }
  return (
    <span class={BADGE} aria-hidden="true">
      <Icon of={backendIcon(kind)} size={15} />
    </span>
  );
}

function whoWords(card: RouteCard): string {
  if (card.line.is_open) return "anyone can call";
  if (card.line.auth === "none") return "no sign-in";
  return card.api_key ? `${card.line.auth} · API key` : card.line.auth;
}

function whereWords(card: RouteCard): string {
  const waits = card.line.waits_ms ? ` · waits ${msWords(card.line.waits_ms)}` : "";
  if (card.backend_kind === "mock") return "answers itself";
  if (card.backend_kind === "AWS service") return "AWS service · no code runs";
  return `${card.backend_kind}${waits}`;
}

function RouteFace({ card, isOpen, onToggle }: { card: RouteCard; isOpen: boolean; onToggle: () => void }) {
  const line = card.line;
  const bad = line.tone === "bad";
  const numbers = routeNumbersWords(line);
  return (
    <button type="button" class={`${LINE}${bad ? " aa-bad" : ""}`} aria-expanded={isOpen} onClick={onToggle}>
      <span class={METHOD}>{line.method || "ROUTE"}</span>
      <span class="tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0">
        <b class="tw:font-mono tw:text-[.84rem] tw:font-semibold tw:truncate">{line.key}</b>
        <small
          class={`tw:flex tw:items-center tw:gap-1.5 tw:text-[.76rem] ${line.is_open ? "tw:text-warn" : "tw:text-muted"}`}
        >
          <Icon of={line.is_open || line.auth === "none" ? Unlock : Lock} size={12} />
          {whoWords(card)}
        </small>
      </span>
      <span class="tw:text-line-2" aria-hidden="true">
        <Icon of={ArrowRight} size={15} />
      </span>
      <span class="tw:flex tw:items-center tw:gap-2.5 tw:min-w-0">
        <BackendBadge kind={card.backend_kind} />
        <span class="tw:min-w-0">
          <b class="tw:block tw:font-medium tw:text-[.84rem] tw:truncate">{card.backend_name || card.backend_kind}</b>
          <small class="tw:text-muted tw:text-[.74rem]">{whereWords(card)}</small>
        </span>
      </span>
      <span class="tw:text-right tw:text-[.78rem] tw:text-muted tw:leading-snug tw:[font-variant-numeric:tabular-nums]">
        {numbers ? (
          <>
            <b class="tw:text-ink tw:font-semibold tw:text-[.84rem]">
              {line.calls === null ? "" : countWords(line.calls)}
            </b>
            {" calls"}
            <br />
            <span class={bad ? "tw:text-bad tw:font-semibold" : ""}>{numbers.split(" · ").slice(1).join(" · ")}</span>
          </>
        ) : null}
      </span>
      <span class="tw:text-muted tw:motion-safe:[transition:rotate_.25s_ease] tw:in-aria-expanded:rotate-180">
        <Icon of={ChevronDown} size={15} />
      </span>
    </button>
  );
}

function RouteOpened({ card, place }: { card: RouteCard; place: TabPlace }) {
  const line = card.line;
  return (
    <div class={OPENED}>
      <p>{card.sentence}</p>
      {line.why && line.tone === "bad" ? (
        <p class="tw:text-bad">
          {`${line.key}: ${line.why}. `}
          <a class="tw:text-bad" href={apiPage(place.name, "performance", place.stage)}>
            See Performance
          </a>
        </p>
      ) : null}
      {card.backend_kind === "Lambda" && card.backend_name ? (
        <p>
          <a href={pageRoute("lambda_functions", "function", card.backend_name, {})}>{`Open λ ${card.backend_name}`}</a>
        </p>
      ) : null}
      {card.command ? (
        <>
          <p class="tw:text-muted tw:text-[.8rem] tw:mb-1.5!">Try it</p>
          <Command text={card.command} />
        </>
      ) : null}
    </div>
  );
}

function Tree({ tab, place }: { tab: Tab; place: TabPlace }) {
  const worst = tab.routes.find((card) => card.line.tone === "bad");
  const [open, setOpen] = useState(worst?.line.key ?? "");
  const lines = routeTree(tab.routes);
  return (
    <section class={PANEL} aria-label="Every route">
      <div class={PANEL_HEAD}>
        <h2>Who may call each route, and where it goes</h2>
        <span>{tab.routes_from ? `calls from ${tab.routes_from}` : "a route opens to try it"}</span>
      </div>
      <div class={PATH}>
        <Icon of={Globe} size={15} />
        <b class="tw:text-ink">/</b>
        {tab.api.stage}
      </div>
      {lines.map((tree: TreeLine) => {
        const indent = { marginLeft: `${tree.depth * INDENT}px` };
        if (tree.kind === "folder") {
          return (
            <div key={`folder ${tree.path}`} class={PATH} style={indent}>
              <Icon of={Folder} size={15} />
              <b class="tw:text-ink">{tree.path}</b>
            </div>
          );
        }
        const key = tree.card.line.key;
        const isOpen = key === open;
        return (
          <div key={key} style={indent}>
            <RouteFace card={tree.card} isOpen={isOpen} onToggle={() => setOpen(isOpen ? "" : key)} />
            {isOpen ? <RouteOpened card={tree.card} place={place} /> : null}
          </div>
        );
      })}
    </section>
  );
}

function guardIcon(guard: Guard) {
  if (guard.kind === "none") return Unlock;
  if (guard.kind === "IAM") return ShieldCheck;
  return Lock;
}

function guardWords(guard: Guard): string {
  if (guard.kind === "none") return guard.is_open ? "open to anyone" : "nothing checks who calls";
  const reads = guard.reads ? ` · reads ${guard.reads}` : "";
  const runs = guard.function ? ` · runs λ ${guard.function}` : "";
  return `${guard.kind}${reads}${runs}`;
}

function Guards({ guards }: { guards: Guard[] }) {
  return (
    <section class={PANEL} aria-label="Who may call">
      <div class={PANEL_HEAD}>
        <h2>Who may call</h2>
      </div>
      {guards.map((guard) => (
        <div key={guard.label} class={SIDE_LINE}>
          <span class={GUARD_BADGE} aria-hidden="true">
            <Icon of={guardIcon(guard)} size={15} />
          </span>
          <div class="tw:min-w-0">
            <b class="tw:block">{guard.label}</b>
            <small class="tw:block tw:text-muted tw:text-[.78rem] tw:leading-normal tw:break-words">
              {guardWords(guard)}
            </small>
            <div class="tw:flex tw:flex-wrap tw:gap-1 tw:mt-1.5">
              {guard.routes.map((route) => (
                <span key={route} class={ROUTE_TAG}>
                  {route}
                </span>
              ))}
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}

interface Reached {
  kind: string;
  name: string;
  routes: number;
  calls: number;
  isBad: boolean;
}

function reached(cards: RouteCard[]): Reached[] {
  const found = new Map<string, Reached>();
  for (const card of cards) {
    const name = card.backend_name || card.backend_kind;
    const each = found.get(name) ?? { kind: card.backend_kind, name, routes: 0, calls: 0, isBad: false };
    each.routes += 1;
    each.calls += card.line.calls ?? 0;
    each.isBad ||= card.line.tone === "bad";
    found.set(name, each);
  }
  return [...found.values()].sort((a, b) => b.calls - a.calls);
}

function Reaches({ cards }: { cards: RouteCard[] }) {
  return (
    <section class={PANEL} aria-label="What it reaches">
      <div class={PANEL_HEAD}>
        <h2>What it reaches</h2>
      </div>
      {reached(cards).map((each) => (
        <div key={each.name} class={SIDE_LINE}>
          <BackendBadge kind={each.kind} />
          <div class="tw:min-w-0">
            {each.kind === "Lambda" ? (
              <a class="tw:block tw:font-semibold" href={pageRoute("lambda_functions", "function", each.name, {})}>
                {each.name}
              </a>
            ) : (
              <b class="tw:block">{each.name}</b>
            )}
            <small class={`tw:block tw:text-[.78rem] ${each.isBad ? "tw:text-bad" : "tw:text-muted"}`}>
              {`${each.kind} · ${each.routes} ${each.routes === 1 ? "route" : "routes"}${each.calls ? ` · ${countWords(each.calls)} calls` : ""}${each.isBad ? " · failing" : ""}`}
            </small>
          </div>
        </div>
      ))}
    </section>
  );
}

function Strip({ tab }: { tab: Tab }) {
  const paths = new Set(tab.routes.map((card) => card.line.path)).size;
  const checked = tab.guards.filter((guard) => guard.kind !== "none");
  const backends = reached(tab.routes);
  const kinds = [...new Set(backends.map((each) => each.kind))];
  const waits = Math.max(0, ...tab.routes.map((card) => card.line.waits_ms));
  const open = tab.routes.filter((card) => card.line.is_open);
  return (
    <dl class={`${STRIP} ${OV_ENTER}`} style={{ "--aa-step": 1 }}>
      <Stat label="Routes">
        <dd>
          {tab.routes.length}
          <small>{`${paths} ${paths === 1 ? "path" : "paths"}`}</small>
        </dd>
      </Stat>
      <Stat label="Open to anyone" tone={open.length ? "warn" : "ok"}>
        <dd>
          {tab.open_routes}
          <small>{open.map((card) => card.line.key).join(", ") || "every route checks"}</small>
        </dd>
      </Stat>
      <Stat label="Authorizers">
        <dd>
          {checked.length}
          <small>{checked.map((guard) => guard.kind).join(" · ")}</small>
        </dd>
      </Stat>
      <Stat label="Backends">
        <dd>
          {backends.length}
          <small>{kinds.join(" · ")}</small>
        </dd>
      </Stat>
      <Stat label="Time limit">
        <dd>
          {waits ? msWords(waits) : "—"}
          <small>API Gateway waits</small>
        </dd>
      </Stat>
    </dl>
  );
}

function verdictLinks(tab: Tab, place: TabPlace) {
  const bad = tab.routes.find((card) => card.line.tone === "bad");
  if (!bad) return [];
  return [
    { label: `What's failing on ${bad.line.key}`, href: apiPage(place.name, "errors", place.stage), isPrimary: true },
  ];
}

function Body({ tab, place }: { tab: Tab; place: TabPlace }) {
  return (
    <>
      <VerdictPanel verdict={tab.verdict} findings={tab.findings} links={verdictLinks(tab, place)} />
      <Unread errors={tab.errors} />
      <Strip tab={tab} />
      <div class={`${SIDE_COLUMNS} ${OV_ENTER}`} style={{ "--aa-step": 2 }}>
        <Tree tab={tab} place={place} />
        <aside class="tw:flex tw:flex-col tw:gap-4.5 tw:min-w-0">
          <Guards guards={tab.guards} />
          <Reaches cards={tab.routes} />
        </aside>
      </div>
      <TabFixes findings={tab.findings} api={tab.api} step={3} />
      <Passing checks={tab.passing} />
    </>
  );
}

/** The Routes tab of the API `place` names, on its stage. */
export function RoutesTab({ place }: { place: TabPlace }) {
  const [readings, readAgain] = useReadings();
  const read = useTab<Tab>("routes", place, readings, false);
  return (
    <>
      <div class="aa-ag-bar tw:flex tw:justify-end">
        <ReadAgain reading={read.reading} onRead={readAgain} />
      </div>
      <TabState name={place.name} read={read} what="routes" />
      {read.data ? <Body tab={read.data} place={place} /> : null}
    </>
  );
}
