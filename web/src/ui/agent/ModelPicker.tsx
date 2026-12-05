/**
 * The Agent page's Amazon Bedrock model picker, so a model is picked rather than typed: three cards for the models
 * worth starting with (fast and cheap, balanced, most capable), then a field that opens a searchable list of the
 * region's models (GET /api/agent/models): your inference profiles first, each naming the model it points to, then
 * each company's models with their logo, the ways to call them and their price. Pointing at a model shows every way to
 * call it beside the list, where its requests go and what each costs; a model that can't call tools is listed but
 * can't be picked. Under the field, a switch picks where the picked model's requests may go (its region's geography by
 * default, or Global for less). ↑ ↓ move, ← → pick the way to call it, Enter picks, Esc closes; an ID or ARN the list
 * hasn't got can be used as typed. Loaded with import() by ModelPanel, so react-icons isn't in the first load.
 */

import { Check, RefreshCw, Search, Star } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { type AgentModels, type PickerModel, readAgentModels } from "../../api/agent";
import type { ModelRoute } from "../../api/models";
import { stepTo } from "../../lib/choices";
import {
  ALL,
  companyChips,
  findPicked,
  flatLines,
  globalTradeOff,
  isLinePicked,
  linePicked,
  type Picked,
  type PickerLine,
  pickerGroups,
  quickPickModels,
  routeChoice,
  sharedRoutes,
  whereWords,
  YOURS,
} from "../../lib/modelPicker";
import { dollars, routeTone } from "../../lib/models";
import { ProviderLogo } from "../chat/ProviderLogo";
import { Icon } from "../Icon";
import { useOutsideClick } from "../RegionPicker";

const DOWN = "ArrowDown";
const UP = "ArrowUp";
const LEFT = "ArrowLeft";
const RIGHT = "ArrowRight";
const ENTER = "Enter";
const ESCAPE = "Escape";
const LIST_ID = "aa-mp-list";

const PICKER = "aa-mp tw:flex tw:flex-col tw:gap-3 tw:min-w-0";
const LABEL = "aa-mp-label tw:m-0 tw:text-[.8rem] tw:text-muted";
const CARDS = "aa-mp-cards tw:grid tw:gap-2.5 tw:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]";
const CARD = [
  "aa-mp-card tw:relative tw:flex tw:flex-col tw:gap-1 tw:p-3.5 tw:border tw:border-line-2 tw:rounded-xl",
  "tw:bg-page tw:text-left tw:text-ink tw:cursor-pointer tw:[font:inherit]",
  "tw:[transition:border-color_.12s,background-color_.12s] tw:motion-reduce:[transition:none]",
  "tw:hover:border-accent tw:[&.aa-on]:border-accent tw:[&.aa-on]:bg-accent-soft",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:2px]",
].join(" ");
const CARD_KIND = "aa-mp-kind tw:text-[.7rem] tw:font-semibold tw:uppercase tw:tracking-[.08em] tw:text-accent";
const CARD_TICK = "aa-mp-tick tw:absolute tw:top-3 tw:right-3 tw:text-accent";
const PRICE = "aa-mp-price tw:[font:.76rem_var(--mono)] tw:text-muted tw:whitespace-nowrap tw:[&_b]:text-ink";
const FIELD_BOX = "aa-mp-field-box tw:relative tw:flex tw:flex-col tw:gap-1";
const FIELD = [
  "aa-mp-field tw:flex tw:items-center tw:gap-3 tw:w-full tw:min-h-12 tw:py-2 tw:px-3 tw:border",
  "tw:border-line-2 tw:rounded-xl tw:bg-page tw:text-ink tw:text-left tw:cursor-pointer tw:[font:inherit]",
  "tw:hover:border-accent tw:[.aa-mp-open_&]:border-accent",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:2px]",
].join(" ");
const FACE_NAMES = "aa-mp-face tw:flex tw:flex-col tw:min-w-0 tw:leading-[1.35]";
const FACE_NAME = "aa-mp-name tw:font-semibold tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
const SUB = "aa-mp-sub tw:text-[.78rem] tw:text-muted tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap";
const CARET = [
  "aa-mp-caret tw:ml-auto tw:text-muted tw:text-[.8rem] tw:[transition:transform_.12s]",
  "tw:[.aa-mp-open_&]:[transform:rotate(180deg)] tw:motion-reduce:[transition:none]",
].join(" ");
const POP = [
  "aa-mp-pop tw:absolute tw:top-[100%] tw:left-0 tw:right-0 tw:z-30 tw:mt-1.5 tw:grid",
  "tw:grid-cols-[minmax(0,1fr)_280px] tw:[@media(max-width:720px)]:grid-cols-1",
  "tw:max-h-[min(520px,72vh)] tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:overflow-hidden",
  "tw:[box-shadow:0_18px_44px_-12px_rgba(20,16,12,.32)] tw:[animation:aa-rise_.16s_ease_both]",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const POP_LEFT = "aa-mp-left tw:flex tw:flex-col tw:min-h-0 tw:border-r tw:border-r-line";
const SEARCH = [
  "aa-mp-search tw:flex tw:items-center tw:gap-2 tw:py-2 tw:px-3 tw:border-b tw:border-b-line tw:text-muted",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0 tw:[&_input]:bg-transparent",
  "tw:[&:is(html_*)_input]:p-1 tw:[&_input]:text-ink tw:[&:is(html_*)_input]:[font:.92rem_var(--sans)]",
  "tw:[&:is(html_*)_input:focus]:[outline:none]",
].join(" ");
const CHIPS = "aa-mp-chips tw:flex tw:flex-wrap tw:gap-1.5 tw:py-2 tw:px-3 tw:border-b tw:border-b-line";
const CHIP = [
  "aa-mp-chip tw:inline-flex tw:items-center tw:h-6.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-full tw:bg-transparent",
  "tw:text-[.76rem] tw:text-muted tw:cursor-pointer tw:hover:border-accent tw:[&.aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:border-transparent tw:[&.aa-on]:text-accent-deep tw:[&.aa-on]:font-semibold",
].join(" ");
const LIST = "aa-mp-list tw:m-0 tw:p-1 tw:list-none tw:overflow-y-auto tw:flex-1 tw:[&_ul]:m-0 tw:[&_ul]:p-0";
const GROUP_HEAD = [
  "aa-mp-group tw:block tw:pt-2.5 tw:px-2.5 tw:pb-1 tw:text-[.7rem] tw:uppercase tw:tracking-[.08em]",
  "tw:text-muted tw:font-medium",
].join(" ");
const LINE = [
  "aa-mp-line tw:grid tw:grid-cols-[auto_minmax(0,1fr)_auto] tw:items-center tw:gap-2.5 tw:py-1.5 tw:px-2",
  "tw:rounded-lg tw:cursor-pointer tw:[&.aa-marked]:bg-paper-2 tw:[&.aa-off]:opacity-55",
  "tw:[&.aa-off]:cursor-default",
].join(" ");
const LINE_NAME = "aa-mp-line-name tw:text-[.9rem] tw:[.aa-picked_&]:font-semibold tw:[.aa-picked_&]:text-accent-deep";
const LINE_TAGS = "aa-mp-line-tags tw:flex tw:items-center tw:justify-end tw:gap-1";
const TAG = [
  "aa-mp-tag tw:inline-block tw:py-0 tw:px-1.5 tw:rounded-md tw:text-[.7rem] tw:font-medium tw:leading-[1.7]",
  "tw:whitespace-nowrap tw:border tw:border-transparent",
  "tw:[&.aa-route-region]:bg-paper-2 tw:[&.aa-route-region]:text-ink",
  "tw:[&.aa-route-geography]:bg-accent-soft tw:[&.aa-route-geography]:text-accent-deep",
  "tw:[&.aa-route-global]:bg-[color-mix(in_srgb,var(--ok)_14%,var(--surface))] tw:[&.aa-route-global]:text-ok",
  "tw:[&.aa-route-yours]:border-line-2 tw:[&.aa-route-yours]:text-muted",
  "tw:[&.aa-tag-warn]:border-warn tw:[&.aa-tag-warn]:text-warn",
].join(" ");
const KEYS = "aa-mp-keys tw:m-0 tw:py-1.5 tw:px-3 tw:border-t tw:border-t-line tw:text-[.72rem] tw:text-muted";
const SIDE = [
  "aa-mp-side tw:flex tw:flex-col tw:gap-2.5 tw:p-3.5 tw:bg-paper tw:overflow-y-auto",
  "tw:[@media(max-width:720px)]:hidden",
].join(" ");
const WAY = [
  "aa-mp-way tw:flex tw:gap-2.5 tw:items-start tw:p-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-left tw:text-ink tw:cursor-pointer tw:[font:inherit] tw:hover:border-accent",
  "tw:[&.aa-on]:border-accent tw:[&.aa-on]:[box-shadow:0_0_0_2px_var(--accent-soft)]",
].join(" ");
const DOT = [
  "aa-mp-dot tw:flex-none tw:w-3.5 tw:h-3.5 tw:mt-[3px] tw:rounded-full tw:border-2 tw:border-line-2",
  "tw:[.aa-on_&]:border-4 tw:[.aa-on_&]:border-accent",
].join(" ");
const ID_TEXT = "aa-mp-id tw:block tw:[font:.68rem_var(--mono)] tw:text-muted tw:[overflow-wrap:anywhere]";
const USE = [
  "aa-mp-use tw:mt-auto tw:py-2 tw:px-3 tw:border-0 tw:rounded-lg tw:bg-accent tw:text-surface tw:font-semibold",
  "tw:cursor-pointer tw:hover:bg-accent-deep tw:[font:inherit]",
].join(" ");
const SWITCH = "aa-mp-switch tw:flex tw:flex-col tw:gap-1.5 tw:py-3 tw:px-3.5 tw:rounded-xl tw:bg-paper";
const SEG =
  "aa-mp-seg tw:inline-flex tw:flex-wrap tw:self-start tw:gap-0.5 tw:p-[3px] tw:border tw:border-line-2 tw:rounded-[10px] tw:bg-surface";
const SEG_BUTTON = [
  "aa-mp-seg-button tw:py-1 tw:px-3 tw:border-0 tw:rounded-[7px] tw:bg-transparent tw:text-muted tw:text-[.84rem]",
  "tw:cursor-pointer tw:[font:inherit] tw:[&.aa-on]:bg-accent-soft tw:[&.aa-on]:text-accent-deep",
  "tw:[&.aa-on]:font-semibold",
].join(" ");
const NOTE = "aa-mp-note tw:m-0 tw:text-[.82rem] tw:text-muted tw:[&_b]:text-ink";
const WARN = "aa-mp-warn tw:m-0 tw:py-2 tw:px-3 tw:border-l-3 tw:border-l-warn tw:bg-warn-soft tw:text-[.84rem]";
const AGAIN = [
  "aa-mp-again tw:inline-flex tw:items-center tw:self-start tw:border-0 tw:bg-transparent tw:p-0",
  "tw:text-[.76rem] tw:text-muted tw:cursor-pointer tw:hover:text-accent tw:[font:inherit]",
].join(" ");

export interface ModelPickerProps {
  /** What model= sends now: a route's ID or ARN, or text typed ('' for nothing picked). */
  picked: string;
  onPick: (invokeId: string) => void;
}

function Price({ route }: { route: ModelRoute | null }) {
  if (!route || route.price_in === null) return null;
  return (
    <span class={PRICE}>
      <b>{dollars(route.price_in)}</b> in · <b>{dollars(route.price_out)}</b> out
    </span>
  );
}

function RouteTag({ route }: { route: ModelRoute }) {
  const words = route.kind === "yours" ? "yours" : route.label;
  return <span class={`${TAG} aa-route-${routeTone(route)}`}>{words}</span>;
}

/** The three cards to start from; a card picks its model's usual way to call it. */
function QuickPicks({ data, picked, onPick }: { data: AgentModels; picked: Picked; onPick: (id: string) => void }) {
  const cards = quickPickModels(data);
  if (!cards.length) return null;
  return (
    <div class={CARDS}>
      {cards.map(({ pick, model }) => {
        const route = sharedRoutes(model).find((each) => each.is_default) ?? sharedRoutes(model)[0] ?? null;
        const isOn = picked.model?.id === model.id && picked.route?.kind !== "yours";
        return (
          <button
            key={pick.kind}
            type="button"
            class={`${CARD}${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            onClick={() => route && onPick(route.invoke_id)}
          >
            {isOn ? (
              <span class={CARD_TICK}>
                <Check size={15} aria-hidden="true" />
              </span>
            ) : null}
            <span class={CARD_KIND}>{pick.title}</span>
            <span class="aa-mp-card-name tw:font-semibold">{model.name}</span>
            <span class="aa-mp-why tw:text-[.78rem] tw:text-muted">{pick.why}</span>
            <Price route={route} />
          </button>
        );
      })}
    </div>
  );
}

/** What the field shows: the model picked (a profile with the model it points to), text typed, or nothing yet. */
function Face({ picked, loading }: { picked: Picked; loading: boolean }) {
  const { model, route } = picked;
  if (!model || !route) {
    const words = picked.typed || (loading ? "Reading the region's models…" : "Pick a model");
    return (
      <span class={FACE_NAMES}>
        <span class={`${FACE_NAME}${picked.typed ? " tw:[font-family:var(--mono)] tw:text-[.86rem]" : ""}`}>
          {words}
        </span>
        {picked.typed ? <span class={SUB}>Used as typed</span> : null}
      </span>
    );
  }
  const isProfile = route.kind === "yours";
  const price =
    route.price_in === null
      ? "price not listed"
      : `${dollars(route.price_in)} in / ${dollars(route.price_out)} out per 1M`;
  return (
    <span class={FACE_NAMES}>
      <span class={FACE_NAME}>{isProfile ? route.label : model.name}</span>
      <span class={SUB}>
        {isProfile ? `→ ${model.name}` : routeChoice(route)} · {price}
      </span>
    </span>
  );
}

function lineSub(line: PickerLine): string {
  if (!line.model) return "Sent to Bedrock as model=";
  if (!line.model.calls_tools) return "Can't call tools, which the agent needs";
  if (line.kind === "profile") return `→ ${line.model.name}`;
  return line.model.status === "ACTIVE" ? "" : "Legacy: AWS is retiring it";
}

interface LineProps {
  line: PickerLine;
  place: number;
  isMarked: boolean;
  isPicked: boolean;
  onPick: () => void;
  onPoint: () => void;
}

function Line({ line, place, isMarked, isPicked, onPick, onPoint }: LineProps) {
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isMarked) item.current?.scrollIntoView({ block: "nearest" });
  }, [isMarked]);
  const model = line.model;
  const isOff = model !== null && !model.calls_tools;
  const routes = model ? (line.route ? [line.route] : sharedRoutes(model)) : [];
  const cheapest = routes.reduce<ModelRoute | null>(
    (best, route) => (route.price_in !== null && (best?.price_in ?? Infinity) > route.price_in ? route : best),
    null,
  );
  const name = line.kind === "profile" && line.route ? line.route.label : (model?.name ?? line.typed);
  const sub = lineSub(line);
  const classes = `${LINE}${isMarked ? " aa-marked" : ""}${isPicked ? " aa-picked" : ""}${isOff ? " aa-off" : ""}`;
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    <li
      ref={item}
      id={`${LIST_ID}-${place}`}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the picker's listbox
      role="option"
      aria-selected={isPicked}
      aria-disabled={isOff}
      class={classes}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      {line.maker ? <ProviderLogo provider={line.maker} /> : <span class="tw:w-8" />}
      <span class="aa-mp-line-names tw:flex tw:flex-col tw:min-w-0 tw:leading-[1.3]">
        <span class={LINE_NAME}>
          {name}
          {isPicked ? <span class="tw:text-accent"> ✓</span> : null}
        </span>
        {sub ? <span class={`${SUB}${isOff ? " tw:[&]:text-bad" : ""}`}>{sub}</span> : null}
      </span>
      <span class={LINE_TAGS}>
        {routes.map((route) => (
          <RouteTag key={route.invoke_id} route={route} />
        ))}
        {cheapest ? (
          <span class={`${PRICE} tw:ml-1`}>
            from <b>{dollars(cheapest.price_in)}</b>
          </span>
        ) : null}
      </span>
    </li>
  );
}

/** Beside the list: every way to call the model pointed at, where each sends requests and what it costs. */
function Side({
  line,
  route,
  onRoute,
  onUse,
}: {
  line: PickerLine | undefined;
  route: ModelRoute | null;
  onRoute: (route: ModelRoute) => void;
  onUse: () => void;
}) {
  const model = line?.model;
  if (!line || !model) {
    return (
      <div class={SIDE}>
        <p class={NOTE}>
          {line ? "Sent to Bedrock as it's typed: an inference profile's ID or ARN, or a model ID." : ""}
        </p>
        {line ? (
          <button type="button" class={USE} onClick={onUse}>
            Use it as typed
          </button>
        ) : null}
      </div>
    );
  }
  const routes = line.route ? [line.route] : sharedRoutes(model);
  const about = !model.calls_tools
    ? "It can't call tools, so the agent can't work with it."
    : line.kind === "profile"
      ? `Your application inference profile: it calls ${model.name}, and its calls are tagged for your cost reports.`
      : routes.length > 1
        ? `${routes.length} ways to call it here. Pick where its requests may go.`
        : "One way to call it here.";
  return (
    <div class={SIDE}>
      <strong class="aa-mp-side-name">{line.kind === "profile" && line.route ? line.route.label : model.name}</strong>
      <p class={NOTE}>{about}</p>
      {routes.map((each) => {
        const isOn = each.invoke_id === route?.invoke_id;
        return (
          <button
            key={each.invoke_id}
            type="button"
            class={`${WAY}${isOn ? " aa-on" : ""}`}
            aria-pressed={isOn}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onRoute(each)}
          >
            <span class={DOT} />
            <span class="tw:flex tw:flex-col tw:gap-0.5 tw:min-w-0">
              <span class="tw:font-semibold tw:text-[.85rem]">
                {each.kind === "yours" ? "Your profile" : each.label}
                {each.is_default && routes.length > 1 ? (
                  <span class={`${TAG} aa-route-geography tw:ml-1.5`}>suggested</span>
                ) : null}
              </span>
              <span class="tw:text-[.74rem] tw:text-muted">{whereWords(each)}</span>
              <Price route={each} />
              <code class={ID_TEXT}>{each.invoke_id}</code>
            </span>
          </button>
        );
      })}
      {model.calls_tools ? (
        <button type="button" class={USE} onMouseDown={(event) => event.preventDefault()} onClick={onUse}>
          Pick {line.kind === "profile" && line.route ? line.route.label : model.name}
        </button>
      ) : null}
    </div>
  );
}

/** The switch under the field: where the picked model's requests may go, when it can be called more than one way. */
function RouteSwitch({
  model,
  route,
  onPick,
}: {
  model: PickerModel;
  route: ModelRoute;
  onPick: (id: string) => void;
}) {
  const routes = sharedRoutes(model);
  if (route.kind === "yours" || routes.length < 2) {
    return <p class={NOTE}>{whereWords(route)}.</p>;
  }
  return (
    <div class={SWITCH}>
      <p class={LABEL}>Where may {model.name}'s requests go?</p>
      <div class={SEG} role="radiogroup" aria-label="Where its requests may go">
        {routes.map((each) => {
          const isOn = each.invoke_id === route.invoke_id;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a segmented switch of buttons, drawn as one control
            <button
              key={each.invoke_id}
              type="button"
              role="radio"
              aria-checked={isOn}
              class={`${SEG_BUTTON}${isOn ? " aa-on" : ""}`}
              onClick={() => onPick(each.invoke_id)}
            >
              {routeChoice(each)}
            </button>
          );
        })}
      </div>
      <p class={NOTE}>
        {whereWords(route)} · <Price route={route} /> per 1M tokens. {globalTradeOff(model)}
      </p>
    </div>
  );
}

/** The company that makes the picked model ('' for text typed), for the field's logo. */
function makerOf(data: AgentModels | null, model: PickerModel | null): string {
  if (!model) return "";
  return data?.providers.find((company) => company.models.includes(model))?.provider ?? "";
}

/**
 * What to start on once the models are read, when what's picked isn't one of them (the setup names the model in use
 * by its family, 'claude-haiku-4-5'): the route the agent answers with now, else the fast pick; '' to leave it.
 */
function startingPick(data: AgentModels, picked: string): string {
  if (findPicked(data, picked).model) return "";
  if (data.in_use) return data.in_use;
  if (picked) return "";
  const fast = quickPickModels(data)[0];
  return fast ? (sharedRoutes(fast.model).find((route) => route.is_default)?.invoke_id ?? "") : "";
}

function useModels(): {
  data: AgentModels | null;
  problem: string;
  loading: boolean;
  again: () => void;
} {
  const [data, setData] = useState<AgentModels | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(true);
  const read = (refresh: boolean) => {
    setLoading(true);
    setProblem("");
    readAgentModels(refresh)
      .then(setData)
      .catch((error: Error) => setProblem(error.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => read(false), []);
  return { data, problem, loading, again: () => read(true) };
}

/** The Bedrock model picker: cards to start from, the searchable field, and where requests may go. */
export default function ModelPicker({ picked, onPick }: ModelPickerProps) {
  const { data, problem, loading, again } = useModels();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [company, setCompany] = useState(ALL);
  const [marked, setMarked] = useState(0);
  const [sideRoute, setSideRoute] = useState<ModelRoute | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const current = findPicked(data, picked);
  useEffect(() => {
    const starting = data ? startingPick(data, picked) : "";
    if (starting) onPick(starting);
  }, [data]);
  const groups = data ? pickerGroups(data, query, company) : [];
  const lines = flatLines(groups);
  const markedLine = lines[marked];

  useOutsideClick(box, isOpen, () => setOpen(false));
  useLayoutEffect(() => {
    if (isOpen) search.current?.focus();
  }, [isOpen]);

  const routeFor = (line: PickerLine | undefined): ModelRoute | null => {
    if (!line?.model) return null;
    if (line.route) return line.route;
    if (current.model?.id === line.model.id && current.route?.kind !== "yours") return current.route;
    return linePicked(line).route;
  };
  const point = (place: number) => {
    setMarked(place);
    setSideRoute(routeFor(lines[place]));
  };
  const open = () => {
    if (!data) return;
    setQuery("");
    setCompany(ALL);
    const starting = flatLines(pickerGroups(data, "", ALL));
    const place = Math.max(
      0,
      starting.findIndex((line) => isLinePicked(line, current)),
    );
    setMarked(place);
    setSideRoute(routeFor(starting[place]));
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) field.current?.focus();
  };
  const use = (line: PickerLine | undefined, route: ModelRoute | null) => {
    if (!line || (line.model && !line.model.calls_tools)) return;
    const id = line.model ? (route ?? linePicked(line).route)?.invoke_id : line.typed;
    if (id) onPick(id);
    close(true);
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === DOWN || event.key === UP) {
      event.preventDefault();
      point(stepTo(marked, event.key === DOWN ? 1 : -1, lines.length));
    } else if ((event.key === LEFT || event.key === RIGHT) && markedLine?.model && !markedLine.route) {
      event.preventDefault();
      const routes = sharedRoutes(markedLine.model);
      const at = routes.findIndex((each) => each.invoke_id === sideRoute?.invoke_id);
      setSideRoute(routes[stepTo(at, event.key === RIGHT ? 1 : -1, routes.length)] ?? null);
    } else if (event.key === ENTER) {
      event.preventDefault();
      use(markedLine, sideRoute);
    } else if (event.key === ESCAPE) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  let place = 0;
  return (
    <div class={PICKER}>
      {data ? <QuickPicks data={data} picked={current} onPick={onPick} /> : null}
      <div class={`${FIELD_BOX}${isOpen ? " aa-mp-open" : ""}`} ref={box}>
        <p class={LABEL} id="aa-mp-label">
          {data ? `Every model in ${data.region}` : "Model"}
        </p>
        <button
          ref={field}
          type="button"
          class={FIELD}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-labelledby="aa-mp-label"
          disabled={!data}
          onClick={() => (isOpen ? close(false) : open())}
          onKeyDown={(event) => {
            if (event.key !== DOWN && event.key !== UP) return;
            event.preventDefault();
            open();
          }}
        >
          {current.model ? <ProviderLogo provider={makerOf(data, current.model)} /> : null}
          <Face picked={current} loading={loading} />
          <span class={CARET} aria-hidden="true">
            ▾
          </span>
        </button>
        {isOpen && data ? (
          <div class={POP}>
            <div class={POP_LEFT}>
              <div class={SEARCH}>
                <Search size={15} aria-hidden="true" />
                <input
                  ref={search}
                  type="text"
                  aria-label="Search models, companies or your profiles"
                  aria-controls={LIST_ID}
                  aria-activedescendant={markedLine ? `${LIST_ID}-${marked}` : undefined}
                  placeholder="Search models or your profiles, or paste an ID"
                  autocomplete="off"
                  spellcheck={false}
                  value={query}
                  onInput={(event) => {
                    setQuery(event.currentTarget.value);
                    const found = flatLines(pickerGroups(data, event.currentTarget.value, company));
                    setMarked(0);
                    setSideRoute(routeFor(found[0]));
                  }}
                  onKeyDown={keyed}
                />
              </div>
              <div class={CHIPS}>
                {companyChips(data).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    class={`${CHIP}${chip.key === company ? " aa-on" : ""}`}
                    aria-pressed={chip.key === company}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setCompany(chip.key);
                      const found = flatLines(pickerGroups(data, query, chip.key));
                      setMarked(0);
                      setSideRoute(routeFor(found[0]));
                    }}
                  >
                    {chip.key === YOURS ? <Icon of={Star} size={12} /> : null}
                    {chip.title}
                  </button>
                ))}
              </div>
              {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the picker's list */}
              <ul class={LIST} id={LIST_ID} role="listbox" aria-label="Models">
                {groups.map((group) => (
                  <li key={group.title} role="presentation">
                    <span class={GROUP_HEAD} aria-hidden="true">
                      {group.title}
                    </span>
                    <ul role="presentation">
                      {group.lines.map((line) => {
                        const at = place++;
                        return (
                          <Line
                            key={line.key}
                            line={line}
                            place={at}
                            isMarked={at === marked}
                            isPicked={isLinePicked(line, current)}
                            onPick={() => use(line, at === marked ? sideRoute : routeFor(line))}
                            onPoint={() => (at === marked ? null : point(at))}
                          />
                        );
                      })}
                    </ul>
                  </li>
                ))}
                {!groups.length ? (
                  <li class="tw:p-3 tw:text-[.85rem] tw:text-muted" role="presentation">
                    No model matches “{query}”. Paste a model ID, an inference profile's ID or an ARN to use it as
                    typed.
                  </li>
                ) : null}
              </ul>
              <p class={KEYS}>↑ ↓ move · ← → way to call it · Enter picks · Esc closes</p>
            </div>
            <Side line={markedLine} route={sideRoute} onRoute={setSideRoute} onUse={() => use(markedLine, sideRoute)} />
          </div>
        ) : null}
      </div>
      {current.model && current.route ? (
        <RouteSwitch model={current.model} route={current.route} onPick={onPick} />
      ) : null}
      {(data?.problems ?? []).map((each) => (
        <p key={each} class={WARN}>
          {each}
        </p>
      ))}
      {problem ? <p class={WARN}>{problem}</p> : null}
      {problem && !data ? (
        <label class="aa-mp-typed tw:flex tw:flex-col tw:gap-1 tw:text-[.8rem] tw:text-muted">
          Or type the model ID, inference profile or ARN
          <input
            value={picked}
            placeholder="apac.anthropic.claude-sonnet-4-5-20250929-v1:0"
            spellcheck={false}
            onInput={(event) => onPick(event.currentTarget.value)}
          />
        </label>
      ) : null}
      {data || problem ? (
        <button type="button" class={AGAIN} onClick={again} disabled={loading}>
          <Icon of={RefreshCw} size={12} />
          {loading ? "Listing the models…" : "List the models again"}
        </button>
      ) : null}
    </div>
  );
}
