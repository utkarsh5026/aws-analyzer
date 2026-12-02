/**
 * A command: one bar with the command (a switcher to any other of the service's), what the call is about and Run, its
 * options folded under the bar once a report shows, the call the bar makes (which can be edited instead) behind </>,
 * and the report under it all.
 */

import { ChevronDown, Code, Play, Settings2 } from "lucide-preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Command, Parameter, Service } from "../api/types";
import { callText } from "../lib/call";
import { matchingCommands, optionsLabel, splitParameters } from "../lib/commandBar";
import { byGroup } from "../lib/find";
import { type Route, routeFor } from "../lib/route";
import { catalog } from "../state";
import { Crumbs } from "./bits";
import { GroupName } from "./GroupName";
import { Icon } from "./Icon";
import { RegionPicker } from "./RegionPicker";
import { Result } from "./Result";
import { useEscape } from "./useEscape";
import { useRuns } from "./useRuns";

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
      <div class="aa-field aa-flag">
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
      <div class="aa-field aa-field-region">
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
    <div class="aa-field">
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
    <details class="aa-doc">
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
  const found = matchingCommands(service.commands, typed);
  const openFirst = (event: KeyboardEvent) => {
    const first = found[0];
    if (event.key !== "Enter" || !first) return;
    event.preventDefault();
    location.hash = routeFor(service.key, first.name);
    onClose();
  };
  return (
    <div class="aa-switch-list">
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
      <div class="aa-switch-items">
        {found.length ? null : <p class="aa-switch-none">No command matches.</p>}
        {[...byGroup(found)].map(([group, commands]) => [
          <p key={group} class="aa-switch-group">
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
    <div class="aa-switch" ref={box}>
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

interface PageProps {
  service: Service;
  command: Command;
  route: Route;
}

export function CommandPage({ service, command, route }: PageProps) {
  const [texts, setTexts] = useState<Texts>(() => ({ ...route.args }));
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

  useEffect(() => {
    if (route.args.run) runForm(false);
  }, []);

  const submit = (event: Event) => {
    event.preventDefault();
    if (typedCall !== null) {
      runCall(typedCall);
      return;
    }
    const target = routeFor(service.key, command.name, { ...values, run: "1" });
    if (target === location.hash) runForm(true);
    else location.hash = target;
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
      <div class="aa-head">
        <Crumbs service={service} group={command.group} />
      </div>
      <form class="aa-form" autocomplete="off" onSubmit={submit}>
        <div class="aa-bar-row">
          <Switcher service={service} command={command} />
          {inBar.length ? <div class="aa-fields aa-in-bar">{inBar.map(field)}</div> : null}
          {options.length ? (
            <button
              class="aa-ghost aa-options"
              type="button"
              aria-expanded={showsOptions}
              aria-controls="options"
              onClick={() => setOptionsToggled(!showsOptions)}
            >
              <Icon of={Settings2} />
              {showsOptions ? "Hide options" : optionsLabel(options, values)}
            </button>
          ) : null}
          <span class="aa-bar-gap" />
          <button class="aa-run" type="submit">
            <Icon of={Play} />
            Run
          </button>
          <button
            class="aa-ghost aa-callswitch"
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
          <div class="aa-fields aa-option-fields" id="options" hidden={!showsOptions}>
            {options.map(field)}
          </div>
        ) : null}
        <div class="aa-callbox" hidden={!showsCall}>
          <input
            type="text"
            aria-label="The call, as you'd write it in a notebook"
            spellcheck={false}
            autocomplete="off"
            value={call}
            onInput={(event) => setTypedCall(event.currentTarget.value)}
          />
          <button class="aa-ghost" type="button" onClick={() => navigator.clipboard?.writeText(`ui.${call}`)}>
            Copy
          </button>
        </div>
      </form>
      <div class={hasReport ? "aa-about aa-clamped" : "aa-about"}>
        <p class="aa-lede" title={hasReport ? command.about : undefined}>
          {command.about}
        </p>
        <Description command={command} clamped={hasReport} />
      </div>
      <Result
        shown={shown}
        service={service}
        onAgain={() => runForm(true)}
        onStop={stop}
        onAction={(action) => runCall(action.call)}
      />
    </>
  );
}
