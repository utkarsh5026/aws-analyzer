/**
 * Amazon Bedrock's side of the agent's model menu: a search box over one list of the region's models (GET
 * /api/agent/models), the suggested ones first, then your inference profiles, then each company's, each line saying
 * what it costs and a click switching to it. Under the list, one choice for all of it: how far requests may travel. ↑ ↓
 * move and Enter picks; an ID or ARN the list hasn't got can be used as typed, and so can one when the models can't be
 * listed.
 */

import { Check, RefreshCw, Search } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type AgentModels, type ModelAsked, readAgentModels } from "../../api/agent";
import { stepTo } from "../../lib/choices";
import {
  anywhereNote,
  flatLines,
  leftOut,
  type PickerLine,
  pickerGroups,
  type Reach,
  reachChoices,
  startingReach,
} from "../../lib/modelPicker";
import { dollars } from "../../lib/models";
import { ProviderLogo } from "../chat/ProviderLogo";
import { Icon } from "../Icon";
import type { ModelChoice } from "./ModelMenu";

const PANE = "aa-mp-bedrock tw:flex tw:flex-col tw:min-w-0 tw:min-h-0";
const SEARCH = [
  "aa-mp-search tw:flex tw:items-center tw:gap-2 tw:py-1.5 tw:pl-3.5 tw:pr-2 tw:border-b tw:border-b-line tw:text-muted",
  "tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0 tw:[&_input]:bg-transparent",
  "tw:[&:is(html_*)_input]:py-1.5 tw:[&:is(html_*)_input]:px-0 tw:[&_input]:text-ink",
  "tw:[&:is(html_*)_input]:[font:.9rem_var(--sans)] tw:[&:is(html_*)_input:focus]:[outline:none]",
].join(" ");
const AGAIN = [
  "aa-mp-again tw:grid tw:place-items-center tw:w-7 tw:h-7 tw:p-0 tw:border-0 tw:rounded-md tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:hover:bg-paper-2 tw:disabled:opacity-40",
].join(" ");
const LIST = [
  "aa-mp-list tw:relative tw:flex-1 tw:min-h-0 tw:m-0 tw:p-1.5 tw:list-none tw:overflow-y-auto tw:[&_ul]:m-0",
  "tw:[&_ul]:p-0 tw:[scrollbar-width:thin] tw:[scrollbar-color:var(--line-2)_transparent]",
].join(" ");
const GROUP =
  "aa-mp-group tw:flex tw:justify-between tw:pr-9 tw:pt-2.5 tw:pl-2 tw:pb-1 tw:text-[.76rem] tw:font-medium tw:text-muted";
const LINE = [
  "aa-mp-line tw:flex tw:items-center tw:gap-2.5 tw:py-[7px] tw:px-2 tw:rounded-lg tw:cursor-pointer",
  "tw:[&.aa-marked]:bg-paper-2 tw:[&.aa-off]:opacity-60 tw:[&.aa-off]:cursor-default",
].join(" ");
const NAME = "aa-mp-name tw:truncate tw:text-[.9rem] tw:font-medium tw:[.aa-picked_&]:text-accent-deep";
const LINE_NOTE = "aa-mp-note tw:truncate tw:text-[.78rem] tw:text-muted tw:[&.aa-warn]:text-warn";
const PRICE = "aa-mp-price tw:flex-none tw:text-[.78rem] tw:text-muted tw:tabular-nums tw:whitespace-nowrap";
const FOOT = "aa-mp-foot tw:flex tw:flex-col tw:gap-1 tw:py-2.5 tw:px-3.5 tw:border-t tw:border-t-line";
const REACH_ROW = "tw:flex tw:items-center tw:flex-wrap tw:gap-x-2 tw:gap-y-1 tw:text-[.8rem] tw:text-muted";
const SEGMENTS = "aa-mp-reach tw:inline-flex tw:gap-0.5 tw:p-0.5 tw:rounded-lg tw:bg-paper-2";
const SEGMENT = [
  "tw:py-[3px] tw:px-2 tw:border-0 tw:rounded-md tw:[background:none] tw:font-sans tw:text-[.8rem] tw:text-muted",
  "tw:cursor-pointer tw:whitespace-nowrap tw:hover:text-ink tw:[&.aa-on]:bg-surface tw:[&.aa-on]:text-ink",
  "tw:[&.aa-on]:font-medium tw:[&.aa-on]:[box-shadow:0_1px_2px_rgba(20,32,28,.12)]",
].join(" ");
const SMALL = "tw:m-0 tw:text-[.78rem] tw:leading-[1.45] tw:text-muted";
const EMPTY = "tw:p-3 tw:text-[.85rem] tw:text-muted";
const WARN = "aa-mp-warn tw:m-3.5 tw:mb-0 tw:py-2 tw:px-3 tw:rounded-lg tw:bg-warn-soft tw:text-[.84rem]";
const LIST_ID = "aa-mp-list";
const PER_MILLION = "Dollars per 1M tokens: what it reads, then what it writes";
const STEPS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** What the server is asked to switch to a Bedrock model. */
function bedrockAsked(model: string): ModelAsked {
  return { provider: "bedrock", model, endpoint: "", api_key: "", deployment: "", api_version: "" };
}

interface Read {
  data: AgentModels | null;
  problem: string;
  loading: boolean;
  again: () => void;
}

function useModels(): Read {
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

function Price({ line }: { line: PickerLine }) {
  const route = line.route;
  if (!route || route.price_in === null) return null;
  return (
    <span class={PRICE} title={PER_MILLION}>
      {dollars(route.price_in)} / {dollars(route.price_out)}
    </span>
  );
}

interface LineProps {
  line: PickerLine;
  place: number;
  isMarked: boolean;
  isInUse: boolean;
  onPick: () => void;
  onPoint: () => void;
}

function Line({ line, place, isMarked, isInUse, onPick, onPoint }: LineProps) {
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isMarked) item.current?.scrollIntoView({ block: "nearest" });
  }, [isMarked]);
  const isOff = !line.sends;
  const states = `${isMarked ? " aa-marked" : ""}${isInUse ? " aa-picked" : ""}${isOff ? " aa-off" : ""}`;
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the search box (aria-activedescendant)
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search box's ↑ ↓ and Enter pick it from the keyboard
    <li
      ref={item}
      id={`${LIST_ID}-${place}`}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: an option of the menu's listbox
      role="option"
      aria-selected={isInUse}
      aria-disabled={isOff}
      class={`${LINE}${states}`}
      title={line.sends}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      onMouseMove={onPoint}
    >
      {line.maker ? <ProviderLogo provider={line.maker} bare /> : null}
      <span class="tw:flex tw:flex-col tw:flex-1 tw:min-w-0 tw:leading-[1.35]">
        <span class={NAME}>{line.name}</span>
        {line.note ? <span class={`${LINE_NOTE}${line.isWarning ? " aa-warn" : ""}`}>{line.note}</span> : null}
      </span>
      <Price line={line} />
      <span class="tw:flex-none tw:w-4 tw:grid tw:text-accent">
        {isInUse ? <Icon of={Check} alone size={15} /> : null}
      </span>
    </li>
  );
}

/** How far requests may travel, for every model of the list, and what going anywhere saves. */
function ReachSwitch({ data, reach, onReach }: { data: AgentModels; reach: Reach; onReach: (reach: Reach) => void }) {
  const choices = reachChoices(data);
  if (choices.length < 2) return null;
  const note = anywhereNote(data);
  return (
    <div class={FOOT}>
      <div class={REACH_ROW}>
        <span id="aa-mp-reach">Requests may go to</span>
        <span class={SEGMENTS} role="radiogroup" aria-labelledby="aa-mp-reach">
          {choices.map((choice) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented switch of buttons, drawn as one control
            <button
              key={choice.reach}
              type="button"
              role="radio"
              aria-checked={choice.reach === reach}
              class={`${SEGMENT}${choice.reach === reach ? " aa-on" : ""}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onReach(choice.reach)}
            >
              {choice.title}
            </button>
          ))}
        </span>
      </div>
      {note ? <p class={SMALL}>{note}</p> : null}
    </div>
  );
}

/** When the models can't be listed: why, and a box for a model's ID. */
function TypedInstead({ problem, onUse }: { problem: string; onUse: (id: string) => void }) {
  const [text, setText] = useState("");
  return (
    <>
      <p class={WARN}>{problem}</p>
      <label class="aa-mp-typed tw:flex tw:flex-col tw:gap-1.5 tw:p-3.5 tw:text-[.82rem] tw:text-muted">
        Or type a model ID, inference profile or ARN, and press Enter
        <input
          class="tw:h-9 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-page tw:text-ink"
          value={text}
          placeholder="us.anthropic.claude-haiku-4-5-20251001-v1:0"
          spellcheck={false}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (text.trim()) onUse(text.trim());
          }}
        />
      </label>
    </>
  );
}

export function BedrockModels({
  busy,
  picked,
  sessionModel,
  onPick,
}: {
  busy: boolean;
  /** The model picked and waiting for a yes, which stays marked. */
  picked: string;
  /** The open session's model, which gets the tick; '' for the one new sessions answer with. */
  sessionModel: string;
  onPick: (choice: ModelChoice) => void;
}) {
  const { data, problem, loading, again } = useModels();
  const [query, setQuery] = useState("");
  const [reach, setReach] = useState<Reach>("geography");
  const [marked, setMarked] = useState(-1);
  const search = useRef<HTMLInputElement>(null);

  const groups = data ? pickerGroups(data, query, reach) : [];
  const lines = flatLines(groups);
  const inUse = sessionModel || data?.in_use;
  const hidden = data && !query.trim() ? leftOut(data) : 0;

  useEffect(() => search.current?.focus(), []);
  useEffect(() => {
    if (!data) return;
    const starting = startingReach(data);
    setReach(starting);
    setMarked(flatLines(pickerGroups(data, query, starting)).findIndex((line) => line.sends === inUse));
  }, [data]);

  const use = (line: PickerLine | undefined) => {
    if (!line?.sends || busy) return;
    onPick({ asked: bedrockAsked(line.sends), name: line.name });
  };
  const keyed = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (step) setMarked(stepTo(marked, step, lines.length));
    else if (event.key === "Enter") use(lines[marked]);
    else return;
    event.preventDefault();
  };

  let place = 0;
  return (
    <div class={PANE}>
      <div class={SEARCH}>
        <Search size={15} aria-hidden="true" />
        <input
          ref={search}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-label="Search models or your profiles"
          aria-controls={LIST_ID}
          aria-activedescendant={lines[marked] ? `${LIST_ID}-${marked}` : undefined}
          placeholder={data ? `Search models in ${data.region}, or paste an ID` : "Search models, or paste an ID"}
          autocomplete="off"
          spellcheck={false}
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setMarked(0);
          }}
          onKeyDown={keyed}
        />
        <button type="button" class={AGAIN} onClick={again} disabled={loading} title="List the models again">
          <Icon of={RefreshCw} alone size={14} />
          <span class="tw:sr-only">List the models again</span>
        </button>
      </div>
      {problem && !data ? (
        <TypedInstead problem={problem} onUse={(id) => onPick({ asked: bedrockAsked(id), name: id })} />
      ) : null}
      {(data?.problems ?? []).map((each) => (
        <p key={each} class={WARN}>
          {each}
        </p>
      ))}
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the menu's list */}
      <ul class={LIST} id={LIST_ID} role="listbox" aria-label="Models">
        {groups.map((group, index) => (
          <li key={group.title} role="presentation">
            <span class={GROUP} aria-hidden="true">
              {group.title}
              {index === 0 && group.lines.some((line) => line.route?.price_in != null) ? (
                <span class="tw:font-normal">in / out per 1M tokens</span>
              ) : null}
            </span>
            <ul role="presentation">
              {group.lines.map((line) => {
                const at = place++;
                return (
                  <Line
                    key={line.key}
                    line={line}
                    place={at}
                    isMarked={at === marked || (Boolean(picked) && line.sends === picked)}
                    isInUse={Boolean(line.sends) && line.sends === inUse}
                    onPick={() => use(line)}
                    onPoint={() => setMarked(at)}
                  />
                );
              })}
            </ul>
          </li>
        ))}
        {hidden ? (
          <li class={EMPTY} role="presentation">
            {hidden} more can't call tools, so the agent can't work with {hidden === 1 ? "it" : "them"}.
          </li>
        ) : null}
        {data && !groups.length ? (
          <li class={EMPTY} role="presentation">
            No model matches “{query}”. Paste a model ID, an inference profile's ID or an ARN to use it as it is.
          </li>
        ) : null}
        {!data && loading ? (
          <li class={EMPTY} role="presentation">
            Reading the region's models…
          </li>
        ) : null}
      </ul>
      {data ? <ReachSwitch data={data} reach={reach} onReach={setReach} /> : null}
    </div>
  );
}
