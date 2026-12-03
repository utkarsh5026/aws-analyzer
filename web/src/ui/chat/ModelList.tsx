/**
 * Bedrock chat's models, drawn by the page from GET /api/bedrock_chat/models rather than as the notebook's one long
 * table: the companies one under another, each with its logo, how many models it has and its lowest price, then its
 * models (each family's newest first) with a tag for each way to call it and the cheapest price. A model opens to
 * every way to call it: the ID to pass as model= with Copy, on demand or which inference profile, where it sends
 * requests and what it costs, the one in use and the cheapest marked. A search box and a chip per company narrow it in
 * the page. It reads the analyzer's cached model and profile lists and changes nothing. Loaded with import() by the
 * command page, so react-icons isn't in the first load.
 */

import { Check, ChevronDown, ChevronRight, Copy, RefreshCw, Search } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ModelRoute, ModelsPage, PageModel, Provider } from "../../api/models";
import { Cards } from "../../blocks/Shared";
import type { Card } from "../../blocks/types";
import { readAgo } from "../../lib/ago";
import {
  ALL_COMPANIES,
  cheapestRoute,
  dollars,
  inUseWords,
  lowestPrice,
  modelsAddress,
  pricesDiffer,
  priceText,
  routeTone,
  shownProviders,
} from "../../lib/models";
import { Icon } from "../Icon";
import { CHIP, GHOST, PILL, SPIN, SR, STATUS } from "../look";
import { useRead } from "../useRead";
import { ProviderLogo } from "./ProviderLogo";

const PAGE = "aa-ml tw:flex tw:flex-col tw:gap-4 tw:mt-4.5";
const TOOLS = "aa-ml-tools tw:flex tw:flex-wrap tw:items-center tw:gap-2";
const SEARCH = [
  "aa-ml-search tw:flex tw:items-center tw:gap-2 tw:[flex:1_1_280px] tw:min-w-0 tw:px-3 tw:border",
  "tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-muted",
  "tw:focus-within:[outline:2px_solid_var(--accent-soft)] tw:focus-within:border-accent",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:py-2 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&:is(html_*)_input]:[outline:none] tw:[&_:focus-visible]:[outline:none]",
  "tw:[&_input]:text-ink",
  "tw:[&_input]:font-sans tw:[&_input]:text-[.9rem] tw:[&_input::-webkit-search-cancel-button]:[filter:grayscale(1)]",
  "tw:[&_input::-webkit-search-cancel-button]:opacity-50",
].join(" ");
const SECTION = "aa-ml-company tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden";
const COMPANY_HEAD = [
  "aa-ml-company-head tw:w-full tw:flex tw:items-center tw:gap-3 tw:py-3 tw:px-4 tw:border-0 tw:bg-paper",
  "tw:text-ink tw:text-left tw:cursor-pointer tw:font-sans tw:text-[.9rem]",
  "tw:[&[aria-expanded=true]]:border-b tw:[&[aria-expanded=true]]:border-b-line",
  "tw:hover:bg-paper-2 tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:-2px]",
].join(" ");
const TABLE = [
  "aa-ml-table tw:w-full tw:[border-collapse:collapse] tw:text-[.9rem]",
  "tw:[&_th]:py-1.5 tw:[&_th]:px-3 tw:[&_th]:text-muted tw:[&_th]:text-[.72rem] tw:[&_th]:font-semibold",
  "tw:[&_th]:[letter-spacing:.06em] tw:[&_th]:uppercase tw:[&_th]:text-left tw:[&_th]:border-b",
  "tw:[&_th]:border-b-line tw:[&_.aa-num]:text-right tw:[&_.aa-num]:whitespace-nowrap",
  "tw:[&_.aa-num]:[font-variant-numeric:tabular-nums]",
].join(" ");
const MODEL_ROW = [
  "aa-ml-model tw:border-b tw:border-b-line tw:[&_td]:py-2 tw:[&_td]:px-3 tw:[&_td]:[vertical-align:middle]",
  "tw:hover:bg-paper tw:[&.aa-in-use]:bg-[color-mix(in_srgb,var(--ok)_8%,var(--surface))]",
].join(" ");
const OPENER = [
  "aa-ml-open tw:flex tw:items-center tw:gap-2 tw:w-full tw:p-0 tw:border-0 tw:[background:none]",
  "tw:text-ink tw:text-left tw:cursor-pointer tw:font-sans tw:text-[.92rem] tw:font-medium",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:rounded-md",
  "tw:[&_.aa-icon]:text-muted",
].join(" ");
const TAGS = "aa-ml-tags tw:flex tw:flex-wrap tw:gap-1.5";
const TAG = [
  "aa-ml-tag tw:inline-block tw:py-0 tw:px-2 tw:rounded-md tw:text-[.78rem] tw:font-medium tw:leading-[1.7]",
  "tw:whitespace-nowrap tw:border tw:border-transparent",
  "tw:[&.aa-route-region]:bg-paper-2 tw:[&.aa-route-region]:text-ink",
  "tw:[&.aa-route-geography]:bg-accent-soft tw:[&.aa-route-geography]:text-accent-deep",
  "tw:[&.aa-route-global]:bg-[color-mix(in_srgb,var(--ok)_14%,var(--surface))] tw:[&.aa-route-global]:text-ok",
  "tw:[&.aa-route-yours]:border-line-2 tw:[&.aa-route-yours]:text-muted",
  "tw:[&.aa-default]:border-current",
].join(" ");
const DETAIL = [
  "aa-ml-routes tw:mt-0 tw:mr-3 tw:mb-3.5 tw:ml-9 tw:border tw:border-line tw:rounded-lg tw:bg-page",
  "tw:overflow-hidden",
].join(" ");
const ROUTE_TABLE = [
  "aa-ml-route-table tw:w-full tw:[border-collapse:collapse] tw:text-[.86rem]",
  "tw:[&_th]:py-1.5 tw:[&_th]:px-3 tw:[&_th]:text-muted tw:[&_th]:text-[.7rem] tw:[&_th]:font-semibold",
  "tw:[&_th]:[letter-spacing:.06em] tw:[&_th]:uppercase tw:[&_th]:text-left tw:[&_th]:border-b",
  "tw:[&_th]:border-b-line tw:[&_td]:py-1.5 tw:[&_td]:px-3 tw:[&_td]:border-b tw:[&_td]:border-b-line",
  "tw:[&_tr:last-child_td]:border-b-0 tw:[&_.aa-num]:text-right tw:[&_.aa-num]:whitespace-nowrap",
  "tw:[&_.aa-in-use]:bg-[color-mix(in_srgb,var(--ok)_8%,var(--surface))]",
].join(" ");
const ID = "aa-ml-id tw:font-mono tw:text-[.82rem] tw:text-ink tw:[overflow-wrap:anywhere] tw:min-w-0";
const COPY = [
  "aa-copy tw:flex-none tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border tw:border-line-2",
  "tw:rounded-md tw:bg-surface tw:text-muted tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent",
  "tw:[&.aa-on]:text-ok tw:[&.aa-on]:border-ok",
].join(" ");
const HINT = "aa-ml-hint tw:m-0 tw:py-2 tw:px-3 tw:border-t tw:border-t-line tw:text-muted tw:text-[.84rem]";
const NOTE = "aa-ml-note tw:m-0 tw:text-muted tw:text-[.86rem] tw:[&_code]:font-mono tw:[&_code]:text-ink";
const COPIED_MS = 1500;

interface ModelListProps {
  args: Record<string, string>;
  /** Grows by one each time the form asks for the models again, so they're listed afresh. */
  again: number;
  /** What the search box starts with (the address's q=, or a link's match=). */
  query: string;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <button
      class={copied ? `${COPY} aa-on` : COPY}
      type="button"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      onClick={copy}
    >
      <Icon of={copied ? Check : Copy} alone size={14} />
    </button>
  );
}

function RouteTag({ route }: { route: ModelRoute }) {
  const title = route.is_default ? `${route.label}: how models() calls it` : route.label;
  return (
    <span class={`${TAG} aa-route-${routeTone(route)}${route.is_default ? " aa-default" : ""}`} title={title}>
      {route.label}
    </span>
  );
}

function routeHint(model: PageModel, cheapest: ModelRoute | null): string {
  if (model.routes.length === 1) return "Only one way to call this model here.";
  if (!cheapest || !pricesDiffer(model)) {
    return "Same price every way: the choice only changes where requests are served.";
  }
  const other = model.routes.find(
    (route) => route.kind !== "yours" && route !== cheapest && route.sends_to !== cheapest.sends_to,
  );
  const keepIn = other ? ` Pick ${other.label} to keep requests in ${other.sends_to}.` : "";
  return `${cheapest.label} is cheapest: requests go to ${cheapest.sends_to}.${keepIn}`;
}

function RouteRow({ route, isCheapest }: { route: ModelRoute; isCheapest: boolean }) {
  return (
    <tr class={route.in_use ? "aa-ml-route aa-in-use" : "aa-ml-route"}>
      <td class="tw:w-[46%]">
        <span class="tw:flex tw:items-center tw:gap-2">
          <code class={ID}>{route.invoke_id}</code>
          <CopyButton text={route.invoke_id} label={`Copy ${route.invoke_id}`} />
        </span>
      </td>
      <td>
        <span class={TAGS}>
          <RouteTag route={route} />
          {route.in_use ? <span class={`${PILL} aa-tone-ok`}>in use</span> : null}
          {isCheapest ? <span class={`${PILL} aa-tone-warn`}>cheapest</span> : null}
        </span>
      </td>
      <td class="tw:text-muted">{route.sends_to || "–"}</td>
      <td class="aa-num">{priceText(route)}</td>
    </tr>
  );
}

function Routes({ model }: { model: PageModel }) {
  const cheapest = cheapestRoute(model);
  const marksCheapest = pricesDiffer(model);
  return (
    <div class={DETAIL}>
      <table class={ROUTE_TABLE}>
        <thead>
          <tr>
            <th>Pass as model=</th>
            <th>Called through</th>
            <th>Sends requests to</th>
            <th class="aa-num">$ in / out per 1M</th>
          </tr>
        </thead>
        <tbody>
          {model.routes.map((route) => (
            <RouteRow key={route.invoke_id} route={route} isCheapest={marksCheapest && route === cheapest} />
          ))}
        </tbody>
      </table>
      <p class={HINT}>{routeHint(model, cheapest)}</p>
    </div>
  );
}

function ModelRows({ model, open, onToggle }: { model: PageModel; open: boolean; onToggle: () => void }) {
  const cheapest = cheapestRoute(model);
  const usual = model.routes.find((route) => route.is_default) ?? model.routes[0];
  return (
    <>
      <tr class={model.in_use ? `${MODEL_ROW} aa-in-use` : MODEL_ROW}>
        <td class="tw:w-[34%]">
          <button class={OPENER} type="button" aria-expanded={open} onClick={onToggle}>
            <Icon of={open ? ChevronDown : ChevronRight} />
            <span>{model.name}</span>
            {model.in_use ? <span class={`${PILL} aa-tone-ok`}>in use</span> : null}
            {model.status !== "ACTIVE" ? <span class={`${PILL} aa-tone-warn`}>legacy</span> : null}
          </button>
        </td>
        <td>
          <span class={TAGS}>
            {model.routes.map((route) => (
              <RouteTag key={route.invoke_id} route={route} />
            ))}
          </span>
        </td>
        <td class="aa-num">{cheapest ? priceText(cheapest) : "–"}</td>
        <td class="tw:w-10">
          {usual ? <CopyButton text={usual.invoke_id} label={`Copy ${usual.invoke_id}`} /> : null}
        </td>
      </tr>
      {open ? (
        <tr class="aa-ml-detail tw:border-b tw:border-b-line">
          <td colSpan={4} class="tw:p-0">
            <Routes model={model} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function Company({
  provider,
  folded,
  onFold,
  opened,
  onOpen,
}: {
  provider: Provider;
  folded: boolean;
  onFold: () => void;
  opened: Set<string>;
  onOpen: (id: string) => void;
}) {
  const lowest = lowestPrice(provider);
  const count = provider.models.length;
  return (
    <section class={SECTION} aria-label={provider.provider}>
      <button class={COMPANY_HEAD} type="button" aria-expanded={!folded} onClick={onFold}>
        <ProviderLogo provider={provider.provider} />
        <span class="tw:text-[1.02rem] tw:font-semibold">{provider.provider}</span>
        <span class="tw:text-muted">{`${count} ${count === 1 ? "model" : "models"}`}</span>
        <span class="tw:flex-1" />
        {lowest !== null ? <span class="tw:text-muted">{`from ${dollars(lowest)} in / 1M`}</span> : null}
        <Icon of={folded ? ChevronRight : ChevronDown} />
      </button>
      {folded ? null : (
        <table class={TABLE}>
          <thead>
            <tr>
              <th>Model</th>
              <th>Ways to call it</th>
              <th class="aa-num">Cheapest $ in / out</th>
              <th>
                <span class={SR}>Copy</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {provider.models.map((model) => (
              <ModelRows key={model.id} model={model} open={opened.has(model.id)} onToggle={() => onOpen(model.id)} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function pageCards(page: ModelsPage): Card[] {
  return [
    { label: "Models", value: page.count.toLocaleString("en-US"), tone: "" },
    { label: "Companies", value: String(page.providers.length), tone: "" },
    { label: "In use", value: inUseWords(page.providers) || page.in_use || "none listed here", tone: "" },
  ];
}

function startOpened(page: ModelsPage): Set<string> {
  const inUse = page.providers.flatMap((provider) => provider.models).filter((model) => model.in_use);
  return new Set(inUse.map((model) => model.id));
}

function toggled(set: Set<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

function ModelsBody({ page, startQuery }: { page: ModelsPage; startQuery: string }) {
  const [query, setQuery] = useState(startQuery);
  const [company, setCompany] = useState(ALL_COMPANIES);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [opened, setOpened] = useState<Set<string>>(() => startOpened(page));
  const shown = shownProviders(page.providers, query, company);
  const chip = (name: string, words: string) => (
    <button
      key={name || "all"}
      class={company === name ? `${CHIP} aa-on` : CHIP}
      type="button"
      aria-pressed={company === name}
      onClick={() => setCompany(name)}
    >
      {words}
    </button>
  );

  return (
    <>
      <Cards block={{ kind: "cards", items: pageCards(page) }} />
      {page.problems.map((problem) => (
        <p key={problem} class={`${STATUS} aa-bad`}>
          {problem}
        </p>
      ))}
      <div class={TOOLS}>
        <label class={SEARCH}>
          <Icon of={Search} />
          <span class={SR}>Search the models</span>
          <input
            type="search"
            placeholder="Search a name, ID, company or profile…"
            value={query}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        {chip(ALL_COMPANIES, "All")}
        {page.providers.map((provider) => chip(provider.provider, provider.provider))}
      </div>
      {shown.map((provider) => (
        <Company
          key={provider.provider}
          provider={provider}
          folded={folded.has(provider.provider) && !query}
          onFold={() => setFolded(toggled(folded, provider.provider))}
          opened={opened}
          onOpen={(id) => setOpened(toggled(opened, id))}
        />
      ))}
      {shown.length ? null : <p class={STATUS}>No model matches that. Clear the search or pick All.</p>}
      <p class={NOTE}>
        Short names work too: <code>model='opus'</code>, <code>'sonnet'</code> or <code>'haiku'</code> pick the current
        Claude model of that kind. A model you haven't enabled fails with AccessDeniedException: enable it in the
        Bedrock console under Model access. $ per 1M tokens at {page.price_basis}.
      </p>
    </>
  );
}

/** The models a command page shows in place of the notebook's report. */
export default function ModelList({ args, again, query }: ModelListProps) {
  const [refreshing, setRefreshing] = useState(false);
  const { data, error, reading, readAgain } = useRead<ModelsPage>(modelsAddress(args.match, refreshing));
  const listAgain = () => (refreshing ? readAgain() : setRefreshing(true));
  const asked = useRef(again);
  useEffect(() => {
    if (again === asked.current) return;
    asked.current = again;
    listAgain();
  }, [again]);
  return (
    <div class={PAGE}>
      <p class={STATUS} role="status">
        {reading ? (
          <>
            <span class={SPIN} aria-hidden="true" /> Listing the models and inference profiles…
          </>
        ) : data ? (
          <>
            {`${data.region ? `${data.region} · ` : ""}listed ${readAgo(data.read_at)}.`}
            <button class={GHOST} type="button" onClick={listAgain}>
              <Icon of={RefreshCw} />
              List again
            </button>
          </>
        ) : null}
      </p>
      {error ? <p class={`${STATUS} aa-bad`}>{`Couldn't list the models: ${error}`}</p> : null}
      {data ? <ModelsBody key={data.read_at} page={data} startQuery={query} /> : null}
    </div>
  );
}
