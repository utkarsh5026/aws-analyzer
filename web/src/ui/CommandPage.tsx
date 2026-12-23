/**
 * A command: one bar with the command (a switcher to any other of the service's), what the call is about and Run, its
 * options folded under the bar once a report shows, the call the bar makes (which can be edited instead) behind </>,
 * and the report under it all.
 */

import { ChevronDown, Code, Play, RefreshCw, Settings2 } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Command, Parameter, Service } from "../api/types";
import { RowFilterContext } from "../blocks/Table";
import type { Action } from "../blocks/types";
import { callText } from "../lib/call";
import { matchingCommands, optionsLabel, splitParameters } from "../lib/commandBar";
import { byGroup } from "../lib/find";
import { isModelsCommand } from "../lib/models";
import { listedCommands, pageForCall } from "../lib/pages";
import { isRankingCommand } from "../lib/ranked";
import { commandArgs, FILTER_ARG, parseRoute, type Route, routeFor } from "../lib/route";
import { countRows, filterWords } from "../lib/rowFilter";
import { catalog, openInNewTab } from "../state";
import { Crumbs } from "./bits";
import { GroupName } from "./GroupName";
import { Icon } from "./Icon";
import { ListFilter } from "./ListFilter";
import { GHOST, HEAD, RUN, STATUS } from "./look";
import { RegionPicker } from "./RegionPicker";
import { Result } from "./Result";
import { RankedFiles } from "./s3/RankedFiles";
import { useEscape } from "./useEscape";
import { useRuns } from "./useRuns";
import { WatchPageButton } from "./watch/WatchButton";

const FIELD = [
  "aa-field tw:[.aa-in-bar_&]:flex tw:[.aa-in-bar_&]:[flex:1_1_220px] tw:[.aa-in-bar_&]:items-center",
  "tw:[.aa-in-bar_&]:gap-2 tw:[.aa-in-bar_&]:min-w-0 tw:[.aa-in-bar_&]:pt-0 tw:[.aa-in-bar_&]:pr-1",
  "tw:[.aa-in-bar_&]:pb-0 tw:[.aa-in-bar_&]:pl-2.5 tw:[.aa-in-bar_&]:border",
  "tw:[.aa-in-bar_&]:border-line-2 tw:[.aa-in-bar_&]:rounded-lg tw:[.aa-in-bar_&]:bg-page",
  "tw:[.aa-in-bar_&:focus-within]:[outline:2px_solid_var(--accent-soft)]",
  "tw:[.aa-in-bar_&:focus-within]:border-accent tw:[.aa-in-bar_&_label]:flex-none",
  "tw:[.aa-in-bar_&_label]:m-0 tw:[.aa-in-bar_&_label]:text-[.74rem]",
  "tw:[.aa-in-bar_&_input[type=text]]:flex-1 tw:[.aa-in-bar_&_input[type=text]]:min-w-0",
  "tw:[.aa-in-bar_&_input[type=text]]:py-1.5 tw:[.aa-in-bar_&_input[type=text]]:px-0",
  "tw:[.aa-in-bar_&_input[type=text]]:border-0 tw:[.aa-in-bar_&_input[type=text]]:[background:none]",
  "tw:[.aa-in-bar_&_input[type=text]]:[outline:none] tw:[.aa-in-bar_&.aa-flag]:flex-none",
  "tw:[.aa-in-bar_&.aa-flag]:pr-2.5 tw:[.aa-in-bar_&.aa-flag_label]:py-1.5",
  "tw:[.aa-in-bar_&.aa-flag_label]:px-0 tw:[.aa-in-bar_&.aa-field-region]:p-0",
  "tw:[.aa-in-bar_&.aa-field-region]:border-0 tw:[.aa-in-bar_&.aa-field-region]:[background:none]",
  "tw:[&_label]:block tw:[&_label]:mb-[3px] tw:[&_label]:[font:.8rem_var(--mono)]",
  "tw:[&_label]:text-muted tw:[&_label_b]:text-accent-deep tw:[&_label_b]:font-semibold",
  "tw:[&_input[type=text]]:w-full tw:[&_input[type=text]]:py-[7px] tw:[&_input[type=text]]:px-2.5",
  "tw:[&_input[type=text]]:border tw:[&_input[type=text]]:border-line-2",
  "tw:[&_input[type=text]]:rounded-[7px] tw:[&_input[type=text]]:bg-page",
  "tw:[&_input[type=text]]:text-ink tw:[&_input[type=text]]:[font:.88rem_var(--mono)]",
  "tw:[&:is(html_*)_input[type=text]:focus]:[outline:2px_solid_var(--accent-soft)]",
  "tw:[&:is(html_*)_input[type=text]:focus]:border-accent tw:[&.aa-flag_label]:flex",
  "tw:[&.aa-flag_label]:items-center tw:[&.aa-flag_label]:gap-2 tw:[&.aa-flag_label]:pt-5.5",
].join(" ");
const DOC = [
  "aa-doc tw:[.aa-about_&]:flex-none tw:[.aa-about_&[open]]:[flex-basis:100%]",
  "tw:[&_summary]:text-accent tw:[&_summary]:cursor-pointer tw:[&_summary]:text-[.88rem]",
  "tw:[&_pre]:max-w-[54rem] tw:[&_pre]:mt-2 tw:[&_pre]:mx-0 tw:[&_pre]:mb-0 tw:[&_pre]:py-3.5",
  "tw:[&_pre]:px-4 tw:[&_pre]:overflow-x-auto tw:[&_pre]:whitespace-pre-wrap",
  "tw:[&:is(html_*)_pre]:rounded-lg tw:[&_pre]:bg-paper tw:[&_pre]:text-[.82rem]",
  "tw:[&_pre]:leading-[1.55]",
].join(" ");
const SWITCH_LIST = [
  "aa-switch-list tw:absolute tw:z-30 tw:top-[calc(100%_+_6px)] tw:left-0 tw:flex tw:flex-col",
  "tw:w-[min(380px,86vw)] tw:max-h-[min(70vh,520px)] tw:border tw:border-line-2 tw:rounded-[10px]",
  "tw:bg-surface tw:[box-shadow:0_12px_32px_rgba(43,38,34,.16)] tw:[&_input]:m-2 tw:[&_input]:py-[7px]",
  "tw:[&_input]:px-2.5 tw:[&_input]:border tw:[&_input]:border-line-2 tw:[&_input]:rounded-[7px]",
  "tw:[&_input]:bg-page tw:[&_input]:text-ink tw:[&_input]:[font-style:inherit]",
  "tw:[&_input]:[font-variant:inherit] tw:[&_input]:[font-weight:inherit]",
  "tw:[&_input]:leading-[inherit] tw:[&_input]:[font-family:inherit] tw:[&_input]:text-[.88rem]",
].join(" ");
const SWITCH_ITEMS = [
  "aa-switch-items tw:overflow-y-auto tw:pt-0 tw:px-1.5 tw:pb-2 tw:[&_a]:flex tw:[&_a]:items-baseline",
  "tw:[&_a]:gap-2.5 tw:[&_a]:py-[5px] tw:[&_a]:px-2 tw:[&_a]:rounded-md tw:[&_a]:text-ink",
  "tw:[&_a]:no-underline tw:[&_a]:text-[.88rem] tw:[&_a_span]:flex-1 tw:[&_a_span]:min-w-0",
  "tw:[&_a_code]:text-muted tw:[&_a_code]:[font:.72rem_var(--mono)] tw:[&_a:hover]:bg-paper-2",
  "tw:[&_a:focus-visible]:bg-paper-2 tw:[&_a.aa-on]:bg-accent-soft tw:[&_a.aa-on]:text-accent-deep",
].join(" ");
const SWITCH_GROUP = [
  "aa-switch-group tw:mt-2.5 tw:mx-1.5 tw:mb-[3px] tw:text-muted tw:text-[.7rem] tw:font-semibold",
  "tw:[letter-spacing:.06em] tw:uppercase",
].join(" ");
const SWITCH = [
  "aa-switch tw:relative tw:flex-none tw:[&_h1]:m-0 tw:[&_h1]:text-[1rem] tw:[&_h1_button]:flex",
  "tw:[&_h1_button]:items-center tw:[&_h1_button]:gap-2 tw:[&_h1_button]:py-1.5 tw:[&_h1_button]:px-2.5",
  "tw:[&_h1_button]:border-0 tw:[&_h1_button]:rounded-lg tw:[&_h1_button]:bg-accent-soft",
  "tw:[&_h1_button]:text-accent-deep tw:[&_h1_button]:[font-style:inherit]",
  "tw:[&_h1_button]:[font-variant:inherit] tw:[&_h1_button]:text-[length:inherit]",
  "tw:[&_h1_button]:leading-[inherit] tw:[&_h1_button]:[font-family:inherit]",
  "tw:[&_h1_button]:font-semibold tw:[&_h1_button]:cursor-pointer tw:[&_h1_button:hover]:bg-paper-2",
  "tw:[&_h1_code]:text-accent tw:[&_h1_code]:[font:400_.78rem_var(--mono)]",
].join(" ");
const FORM = [
  "aa-form tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&):is(html_*)_button]:[font:inherit] tw:[:where(&)_button]:text-inherit tw:max-w-[72rem]",
  "tw:p-1.5 tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:[box-shadow:var(--shadow)]",
].join(" ");
const FIELDS = [
  "aa-fields tw:[&[hidden]]:hidden tw:grid tw:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]",
  "tw:gap-[10px_16px] tw:[&:is(html_*).aa-in-bar]:flex tw:[&.aa-in-bar]:[flex:1_1_300px]",
  "tw:[&.aa-in-bar]:flex-wrap tw:[&.aa-in-bar]:gap-1.5 tw:[&.aa-in-bar]:min-w-0",
].join(" ");
const OPTIONS = [
  "aa-options tw:inline-flex tw:items-center tw:gap-1.5 tw:max-w-[22rem] tw:overflow-hidden",
  "tw:text-ellipsis tw:whitespace-nowrap tw:font-mono tw:text-[.76rem]",
].join(" ");
const CALLSWITCH = [
  "aa-callswitch tw:[align-self:stretch] tw:py-0 tw:px-2.5 tw:[&[aria-pressed='true']]:border-accent",
  "tw:[&[aria-pressed='true']]:text-accent",
].join(" ");
const OPTION_FIELDS =
  "aa-option-fields tw:mt-1.5 tw:mx-1 tw:mb-1 tw:pt-2.5 tw:px-1.5 tw:pb-1 tw:border-t tw:border-t-line";
const CALLBOX = [
  "aa-callbox tw:[&[hidden]]:hidden tw:flex tw:items-center tw:gap-2 tw:min-w-0 tw:mt-1.5 tw:mx-0",
  "tw:mb-0 tw:pt-[5px] tw:pr-1.5 tw:pb-[5px] tw:pl-2.5 tw:border tw:border-dashed tw:border-line-2",
  "tw:rounded-[7px] tw:bg-page tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:border-0",
  "tw:[&_input]:[background:none] tw:[&_input]:text-ink tw:[&_input]:[font:.85rem_var(--mono)]",
  "tw:[&:is(html_*)_input]:[outline:none]",
].join(" ");
const ABOUT = [
  "aa-about tw:flex tw:flex-wrap tw:items-baseline tw:gap-[4px_12px] tw:max-w-[60rem] tw:mt-2.5 tw:mx-0",
  "tw:mb-0",
].join(" ");
const LEDE = [
  "aa-lede tw:max-w-[46rem] tw:mt-0 tw:mx-0 tw:mb-4.5 tw:text-muted tw:[.aa-about_&]:m-0",
  "tw:[.aa-about_&]:text-[.9rem] tw:[.aa-about.aa-clamped_&]:flex-1 tw:[.aa-about.aa-clamped_&]:min-w-0",
  "tw:[.aa-about.aa-clamped_&]:overflow-hidden tw:[.aa-about.aa-clamped_&]:text-ellipsis",
  "tw:[.aa-about.aa-clamped_&]:whitespace-nowrap",
].join(" ");

/** The address's texts for the command's boxes: the page's own arguments and the filter's parameter left out. */
function startingTexts(command: Command, args: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(commandArgs(args)).filter(([name]) => name !== command.filter));
}

/** What a list's filter box starts with: the address's q=, else a match= a link carried (kbs('support')). */
function startingFilter(command: Command, args: Record<string, string>): string {
  return args[FILTER_ARG] ?? (command.filter ? (args[command.filter] ?? "") : "");
}

/** Keeps what the filter box holds in the address, without moving to it (no new run, no new tab). */
function keepFilter(command: Command, text: string) {
  const route = parseRoute(location.hash);
  const args: Record<string, string> = { ...route.args, [FILTER_ARG]: text };
  if (command.filter) delete args[command.filter];
  history.replaceState(null, "", routeFor(route.service, route.command, args));
}

/** A command's option that takes one region gets the region picker instead of a text box. */
const REGION_OPTION = "region";

type Texts = Record<string, string>;
type Flags = Record<string, boolean>;

function isOnByDefault(parameter: Parameter): boolean {
  return parameter.default === "True";
}

function startingFlags(command: Command, args: Texts): Flags {
  const flags: Flags = {};
  for (const parameter of command.parameters) {
    if (parameter.kind !== "flag") continue;
    const given = args[parameter.name];
    flags[parameter.name] = given ? given === "true" : isOnByDefault(parameter);
  }
  return flags;
}

/** The form's values as texts: a flag left as its default is '' (so it stays out of the call and the address). */
function formValues(command: Command, texts: Texts, flags: Flags): Texts {
  const values: Texts = {};
  for (const parameter of command.parameters) {
    if (parameter.kind !== "flag") {
      values[parameter.name] = texts[parameter.name] ?? "";
      continue;
    }
    const checked = flags[parameter.name] ?? false;
    values[parameter.name] = checked === isOnByDefault(parameter) ? "" : String(checked);
  }
  return values;
}

interface FieldProps {
  parameter: Parameter;
  text: string;
  checked: boolean;
  onText: (text: string) => void;
  onFlag: (checked: boolean) => void;
}

function Field({ parameter, text, checked, onText, onFlag }: FieldProps) {
  if (parameter.kind === "flag") {
    return (
      <div class={`${FIELD} aa-flag`}>
        <label>
          <input
            type="checkbox"
            name={parameter.name}
            checked={checked}
            onInput={(event) => onFlag(event.currentTarget.checked)}
          />
          <span>{parameter.name}</span>
        </label>
      </div>
    );
  }
  if (parameter.name === REGION_OPTION) {
    return (
      <div class={`${FIELD} aa-field-region`}>
        <RegionPicker
          label={parameter.required ? "region (needed)" : "region"}
          id={`f-${parameter.name}`}
          value={text}
          yours={catalog.value?.region ?? ""}
          onPick={onText}
        />
      </div>
    );
  }
  return (
    <div class={FIELD}>
      <label for={`f-${parameter.name}`}>
        {parameter.required ? <b>{parameter.name}</b> : parameter.name}
        {parameter.required ? " (needed)" : ""}
      </label>
      <input
        type="text"
        id={`f-${parameter.name}`}
        name={parameter.name}
        value={text}
        placeholder={parameter.required ? "" : parameter.default}
        autocomplete="off"
        spellcheck={false}
        onInput={(event) => onText(event.currentTarget.value)}
      />
    </div>
  );
}

/** The whole docstring, folded: under a report the description is cut to one line, so it's always there then. */
function Description({ command, clamped }: { command: Command; clamped: boolean }) {
  if (!clamped && !command.doc.includes("\n\n")) return null;
  return (
    <details class={DOC}>
      <summary>More</summary>
      <pre>{command.doc}</pre>
    </details>
  );
}

/** Closes the switcher's list on a click outside `box`. */
function useClickOutside(box: { current: HTMLElement | null }, onOutside: () => void) {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    const pressed = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("mousedown", pressed);
    return () => document.removeEventListener("mousedown", pressed);
  }, []);
}

function SwitcherList({ service, command, onClose }: { service: Service; command: Command; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLInputElement>(null);
  useEscape(onClose);
  useLayoutEffect(() => box.current?.focus(), []);
  const found = matchingCommands(listedCommands(service), typed);
  const openFirst = (event: KeyboardEvent) => {
    const first = found[0];
    if (event.key !== "Enter" || !first) return;
    event.preventDefault();
    location.hash = routeFor(service.key, first.name);
    onClose();
  };
  return (
    <div class={SWITCH_LIST}>
      <input
        type="search"
        aria-label={`Find a ${service.title} command`}
        placeholder={`Find a ${service.title} command`}
        ref={box}
        value={typed}
        autocomplete="off"
        spellcheck={false}
        onInput={(event) => setTyped(event.currentTarget.value)}
        onKeyDown={openFirst}
      />
      <div class={SWITCH_ITEMS}>
        {found.length ? null : (
          <p class="aa-switch-none tw:my-1.5 tw:mx-2 tw:text-muted tw:text-[.86rem]">No command matches.</p>
        )}
        {[...byGroup(found)].map(([group, commands]) => [
          <p key={group} class={SWITCH_GROUP}>
            <GroupName group={group} />
          </p>,
          ...commands.map((each) => (
            <a
              key={each.name}
              href={routeFor(service.key, each.name)}
              class={each.name === command.name ? "aa-on" : ""}
              title={each.about}
              onClick={onClose}
            >
              <span>{each.title}</span>
              <code>{each.name}</code>
            </a>
          )),
        ])}
      </div>
    </div>
  );
}

/** The bar's first part: the command's plain title and name, which opens the list of the service's other commands. */
function Switcher({ service, command }: { service: Service; command: Command }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useClickOutside(box, () => setOpen(false));
  return (
    <div class={SWITCH} ref={box}>
      <h1>
        <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
          <span>{command.title || command.name}</span>
          {command.title && command.title !== command.name ? <code>{command.name}</code> : null}
          <Icon of={ChevronDown} />
        </button>
      </h1>
      {open ? <SwitcherList service={service} command={command} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

/** Whether the page draws a command's answer itself, from data, rather than the notebook's report. */
function drawnByPage(service: string, command: string): boolean {
  return isRankingCommand(service, command) || isModelsCommand(service, command);
}

type ModelListModule = typeof import("./chat/ModelList");

interface ModelsProps {
  args: Record<string, string>;
  again: number;
  query: string;
}

/** Bedrock chat's models, loaded with import() the first time they're shown, so the first load has no react-icons. */
function ModelsInPlace({ args, again, query }: ModelsProps) {
  const [list, setList] = useState<ModelListModule["default"] | null>(null);
  useEffect(() => {
    import("./chat/ModelList").then((module) => setList(() => module.default));
  }, []);
  if (!list) return <p class={STATUS}>Loading…</p>;
  const ModelList = list;
  return <ModelList args={args} again={again} query={query} />;
}

interface PageProps {
  service: Service;
  command: Command;
  route: Route;
}

export function CommandPage({ service, command, route }: PageProps) {
  const [texts, setTexts] = useState<Texts>(() => startingTexts(command, route.args));
  const [filterText, setFilterText] = useState(() => startingFilter(command, route.args));
  const [flags, setFlags] = useState<Flags>(() => startingFlags(command, route.args));
  const [typedCall, setTypedCall] = useState<string | null>(null);
  const { shown, runForm, runCall, stop } = useRuns(service, command);
  const [optionsToggled, setOptionsToggled] = useState<boolean | null>(null);
  const [callToggled, setCallToggled] = useState<boolean | null>(null);
  const hasReport = shown.report !== null;
  const showsOptions = optionsToggled ?? !hasReport;
  const showsCall = callToggled ?? !hasReport;
  const { inBar, options } = splitParameters(command);

  const values = formValues(command, texts, flags);
  const call = typedCall ?? callText(command, values);

  const runsNow = Boolean(route.args.run) || command.runs_on_open;
  const drawsItself = drawnByPage(service.key, command.name) && runsNow;
  const [askedAgain, setAskedAgain] = useState(0);
  const isList = command.runs_on_open && !drawsItself;
  const words = isList ? filterWords(filterText) : [];
  const listShown = command.runs_on_open && hasReport;

  useEffect(() => {
    if (runsNow && !drawsItself) runForm(false);
  }, []);

  const filter = (text: string) => {
    setFilterText(text);
    keepFilter(command, text);
  };

  const submit = (event: Event) => {
    event.preventDefault();
    if (typedCall !== null) {
      runCall(typedCall);
      return;
    }
    const pageArgs = command.runs_on_open ? { [FILTER_ARG]: filterText } : { run: "1" };
    const target = routeFor(service.key, command.name, { ...values, ...pageArgs });
    if (target !== location.hash) location.hash = target;
    else if (drawsItself) setAskedAgain(askedAgain + 1);
    else runForm(true);
  };

  const onAction = (action: Action) => {
    const page = pageForCall(service.key, action);
    if (page) openInNewTab(page);
    else runCall(action.call);
  };

  const field = (parameter: Parameter) => (
    <Field
      key={parameter.name}
      parameter={parameter}
      text={texts[parameter.name] ?? ""}
      checked={flags[parameter.name] ?? false}
      onText={(text) => setTexts({ ...texts, [parameter.name]: text })}
      onFlag={(checked) => setFlags({ ...flags, [parameter.name]: checked })}
    />
  );

  return (
    <>
      <div class={HEAD}>
        <Crumbs service={service} group={command.group} />
      </div>
      <form class={FORM} autocomplete="off" onSubmit={submit}>
        <div class="aa-bar-row tw:flex tw:flex-wrap tw:items-center tw:gap-1.5">
          <Switcher service={service} command={command} />
          <WatchPageButton route={route} />
          {inBar.length ? <div class={`${FIELDS} aa-in-bar`}>{inBar.map(field)}</div> : null}
          {options.length ? (
            <button
              class={`${GHOST} ${OPTIONS}`}
              type="button"
              aria-expanded={showsOptions}
              aria-controls="options"
              onClick={() => setOptionsToggled(!showsOptions)}
            >
              <Icon of={Settings2} />
              {showsOptions ? "Hide options" : optionsLabel(options, values)}
            </button>
          ) : null}
          <span class="aa-bar-gap tw:[flex:1_0_0]" />
          {listShown && !showsOptions ? null : (
            <button class={RUN} type="submit">
              <Icon of={listShown ? RefreshCw : Play} />
              {listShown ? "Read again" : "Run"}
            </button>
          )}
          <button
            class={`${GHOST} ${CALLSWITCH}`}
            type="button"
            aria-pressed={showsCall}
            aria-label="The call, as you'd write it in a notebook"
            title="The call, as you'd write it in a notebook"
            onClick={() => setCallToggled(!showsCall)}
          >
            <Icon of={Code} alone />
          </button>
        </div>
        {options.length ? (
          <div class={`${FIELDS} ${OPTION_FIELDS}`} id="options" hidden={!showsOptions}>
            {options.map(field)}
          </div>
        ) : null}
        <div class={CALLBOX} hidden={!showsCall}>
          <input
            type="text"
            aria-label="The call, as you'd write it in a notebook"
            spellcheck={false}
            autocomplete="off"
            value={call}
            onInput={(event) => setTypedCall(event.currentTarget.value)}
          />
          <button class={GHOST} type="button" onClick={() => navigator.clipboard?.writeText(`ui.${call}`)}>
            Copy
          </button>
        </div>
      </form>
      <div class={hasReport ? `${ABOUT} aa-clamped` : ABOUT}>
        <p class={LEDE} title={hasReport ? command.about : undefined}>
          {command.about}
        </p>
        <Description command={command} clamped={hasReport} />
      </div>
      {drawsItself && isModelsCommand(service.key, command.name) ? (
        <ModelsInPlace args={startingTexts(command, route.args)} again={askedAgain} query={filterText} />
      ) : drawsItself && isRankingCommand(service.key, command.name) ? (
        <RankedFiles
          service={service}
          ranking={command.name}
          args={route.args}
          again={askedAgain}
          onAction={onAction}
        />
      ) : (
        <>
          {isList && shown.report ? (
            <ListFilter
              what={command.title || command.name}
              text={filterText}
              count={countRows(shown.report.reports, words)}
              onText={filter}
            />
          ) : null}
          <RowFilterContext.Provider value={words}>
            <Result shown={shown} service={service} onAgain={() => runForm(true)} onStop={stop} onAction={onAction} />
          </RowFilterContext.Provider>
        </>
      )}
    </>
  );
}
