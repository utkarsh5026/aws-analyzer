/**
 * A state machine's Definition tab: its Amazon States Language in the same read-only editor the Code tab uses (colours,
 * line numbers, folding, Ctrl F), beside a list of its states. A click on a state goes to its lines, and the strip over
 * the text says which state the cursor is in, what it calls and where it goes, so the two always agree: the cursor is
 * the one record of the state picked. A state whose definition risks something is marked on its first line.
 */

import {
  ArrowRight,
  Code2,
  Copy,
  FoldVertical,
  Search,
  TriangleAlert,
  UnfoldVertical,
  Workflow,
  WrapText,
} from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { MachinePage, StateLine } from "../../api/stepfunctions";
import { copyText } from "../../blocks/actions";
import type { Viewer } from "../../code/editor";
import { matchingStates, riskMarks, stateAtLine, stateText, writtenStates } from "../../lib/definition";
import { definitionAddress, machineThing } from "../../lib/editorThings";
import { DEFINITION_TAB, enclosing, machinePage, stateNamed } from "../../lib/machinePage";
import { openInCodeEditor } from "../../state";
import { Icon } from "../Icon";
import { StatusLine, useWrap } from "../lambda/CodeParts";
import { CodeView } from "../lambda/CodeView";
import { GHOST, OV_ENTER, OV_PANEL, OV_PANEL_HEAD, QUIET } from "../look";
import { forgetReads } from "../useRead";
import { CalleeName } from "./CalleeName";
import { StateBadge } from "./FlowGraph";

const HEIGHT = "tw:h-[max(420px,calc(100vh_-_390px))]";
const COLUMNS = "tw:grid tw:grid-cols-[minmax(220px,280px)_minmax(0,1fr)] tw:gap-4 tw:items-start";
const SEARCH = [
  "tw:flex tw:items-center tw:gap-1.5 tw:h-8 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface",
  "tw:text-muted tw:focus-within:border-accent tw:[&_input]:flex-1 tw:[&_input]:min-w-0 tw:[&_input]:p-0",
  "tw:[&_input]:border-0 tw:[&_input]:bg-transparent tw:[&_input]:text-ink tw:[&_input]:[font:inherit]",
  "tw:[&_input]:text-[.84rem] tw:[&_input]:[outline:none]",
].join(" ");
const STATE = [
  "aa-sfn-def-state tw:flex tw:items-center tw:gap-2 tw:w-full tw:py-1.5 tw:pr-2 tw:border-0 tw:rounded-md",
  "tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer tw:hover:bg-paper-2 tw:[&.aa-on]:bg-accent-soft",
].join(" ");
const EDITOR = "aa-sfn-def-text tw:border tw:border-line tw:rounded-lg tw:overflow-hidden tw:bg-surface";
const LINK = [
  "tw:p-0 tw:border-0 tw:bg-transparent tw:text-accent tw:cursor-pointer tw:font-mono tw:text-[.78rem]",
  "tw:hover:underline",
].join(" ");
const INDENT_PX = 14;
const FIRST_INDENT_PX = 8;

interface StatesProps {
  page: MachinePage;
  states: StateLine[];
  picked: string;
  onPick: (state: StateLine) => void;
}

function StateRow({ page, state, isOn, onPick }: Omit<StatesProps, "states" | "picked"> & StateRowState) {
  return (
    <li>
      <button
        type="button"
        class={`${STATE}${isOn ? " aa-on" : ""}`}
        style={{ paddingLeft: `${FIRST_INDENT_PX + state.depth * INDENT_PX}px` }}
        aria-current={isOn ? "true" : undefined}
        title={state.why || `${state.kind}, lines ${state.first_line} to ${state.last_line}`}
        onClick={() => onPick(state)}
      >
        <StateBadge layout={page.graph} state={state} />
        <span class="tw:min-w-0 tw:flex-1">
          <span class="tw:block tw:font-mono tw:text-[.8rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
            {state.name}
          </span>
          <span class="tw:block tw:text-[.74rem] tw:text-muted tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
            {state.does || state.kind}
          </span>
        </span>
        {state.tone === "warn" ? (
          <span class="tw:text-warn tw:inline-flex">
            <Icon of={TriangleAlert} alone />
          </span>
        ) : null}
        <span class="tw:text-[.72rem] tw:text-muted tw:tabular-nums">{state.first_line}</span>
      </button>
    </li>
  );
}

interface StateRowState {
  state: StateLine;
  isOn: boolean;
}

/** Scrolls the list, and only the list, to the state the cursor went into. */
function usePickedInSight(picked: string) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = list.current;
    const line = box?.querySelector<HTMLElement>(".aa-on");
    if (!box || !line) return;
    const seen = box.getBoundingClientRect();
    const place = line.getBoundingClientRect();
    if (place.top < seen.top) box.scrollTop -= seen.top - place.top;
    if (place.bottom > seen.bottom) box.scrollTop += place.bottom - seen.bottom;
  }, [picked]);
  return list;
}

function StatesList({ page, states, picked, onPick }: StatesProps) {
  const [text, setText] = useState("");
  const shown = matchingStates(states, text);
  const list = usePickedInSight(picked);
  return (
    <nav class={`tw:flex tw:flex-col tw:gap-2 tw:min-w-0 ${HEIGHT}`} aria-label="Its states">
      <label class={SEARCH}>
        <Icon of={Search} size={14} />
        <input
          type="search"
          placeholder={`Find one of ${states.length} states`}
          aria-label="Find a state"
          value={text}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && shown[0]) onPick(shown[0]);
          }}
        />
      </label>
      <ul ref={list} class="tw:m-0 tw:p-0 tw:list-none tw:flex-1 tw:min-h-0 tw:overflow-auto">
        {shown.map((state) => (
          <StateRow key={state.name} page={page} state={state} isOn={state.name === picked} onPick={onPick} />
        ))}
      </ul>
      {shown.length ? null : <p class={QUIET}>No state matches.</p>}
    </nav>
  );
}

function GoesTo({ state, onName }: { state: StateLine; onName: (name: string) => void }) {
  if (!state.next.length) {
    const ended = state.parent ? `Ends its part of ${state.parent}` : "Ends the workflow";
    return state.ends ? <span class={QUIET}>{ended}</span> : null;
  }
  return (
    <span class="tw:inline-flex tw:flex-wrap tw:items-center tw:gap-x-2.5 tw:gap-y-1">
      {state.next.map((step) => (
        <span key={`${step.target}|${step.label}`} class="tw:inline-flex tw:items-center tw:gap-1" title={step.label}>
          <Icon of={ArrowRight} alone />
          <button type="button" class={LINK} onClick={() => onName(step.target)}>
            {step.target}
          </button>
          {step.kind === "catch" ? <span class="tw:text-[.74rem] tw:text-bad">on error</span> : null}
        </span>
      ))}
    </span>
  );
}

function WorkflowStrip({ page, onName }: { page: MachinePage; onName: (name: string) => void }) {
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-3">
        <strong>The whole workflow</strong>
        <span class="tw:text-muted">
          {"starts at "}
          <button type="button" class={LINK} onClick={() => onName(page.machine.start_at)}>
            {page.machine.start_at}
          </button>
        </span>
      </div>
      <span class={QUIET}>Pick a state, or click in the text, to see what it calls and where it goes.</span>
    </>
  );
}

interface StripProps {
  page: MachinePage;
  state: StateLine;
  onName: (name: string) => void;
  onGraph: () => void;
}

function StateStrip({ page, state, onName, onGraph }: StripProps) {
  const path = enclosing(page, state.name);
  return (
    <>
      <div class="tw:flex tw:items-center tw:gap-3 tw:min-w-0">
        <strong class="tw:font-mono tw:text-[.88rem] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap">
          {state.name}
        </strong>
        <span class="tw:text-muted tw:text-[.8rem] tw:whitespace-nowrap">
          {[state.kind, path.length ? `inside ${path.join(" › ")}` : ""].filter(Boolean).join(" · ")}
        </span>
        <span class="tw:ml-auto tw:inline-flex tw:flex-none tw:gap-1.5">
          <button type="button" class={GHOST} onClick={() => copyText(stateText(page.definition, state))}>
            <Icon of={Copy} />
            Copy state
          </button>
          <button type="button" class={GHOST} onClick={onGraph}>
            <Icon of={Workflow} />
            On the graph
          </button>
        </span>
      </div>
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1">
        {state.calls.map((callee) => (
          <CalleeName key={`${callee.kind}|${callee.reference}|${callee.chosen_by}`} callee={callee} days={page} />
        ))}
        <GoesTo state={state} onName={onName} />
      </div>
    </>
  );
}

/** Opens the definition in the code editor, read afresh: it may have changed since it was last open there. */
function openDefinition(name: string) {
  const of = machineThing(name);
  forgetReads(definitionAddress(of));
  openInCodeEditor({ with: of, fn: of });
}

function Tools(props: {
  page: MachinePage;
  states: StateLine[];
  viewer: () => Viewer | null;
  wrap: boolean;
  onWrap: () => void;
}) {
  const { page, states, viewer, wrap, onWrap } = props;
  const topStates = states.filter((state) => state.depth === 0).map((state) => state.first_line);
  return (
    <div class="tw:flex tw:flex-wrap tw:gap-1.5">
      <button
        type="button"
        class={GHOST}
        title="Opens it in the code editor, where a click opens the code of a function it runs beside it"
        onClick={() => openDefinition(page.machine.name)}
      >
        <Icon of={Code2} />
        Open in the code editor
      </button>
      <button type="button" class={GHOST} onClick={() => viewer()?.find()}>
        <Icon of={Search} />
        Find
      </button>
      <button type="button" class={GHOST} onClick={() => viewer()?.foldLines(topStates)}>
        <Icon of={FoldVertical} />
        Fold states
      </button>
      <button type="button" class={GHOST} onClick={() => viewer()?.unfoldAll()}>
        <Icon of={UnfoldVertical} />
        Unfold
      </button>
      <button type="button" class={`${GHOST} tw:aria-pressed:bg-accent-soft`} aria-pressed={wrap} onClick={onWrap}>
        <Icon of={WrapText} />
        Wrap
      </button>
      <button type="button" class={GHOST} onClick={() => copyText(page.definition)}>
        <Icon of={Copy} />
        Copy all
      </button>
      {page.mermaid ? (
        <button
          type="button"
          class={GHOST}
          title="Copy its flow as a Mermaid flowchart, to paste into a README, a Markdown cell or mermaid.live"
          onClick={() => copyText(page.mermaid)}
        >
          <Icon of={Workflow} />
          Copy as Mermaid
        </button>
      ) : null}
    </div>
  );
}

interface DefinitionProps {
  page: MachinePage;
  args: Record<string, string>;
  /** Opens a state on the Overview's graph. */
  onGraph: (name: string) => void;
}

/** The Definition tab; state= in the address is the state it opens on. */
export function DefinitionTab({ page, args, onGraph }: DefinitionProps) {
  const states = useMemo(() => writtenStates(page.states), [page.states]);
  const marks = useMemo(() => riskMarks(page.states), [page.states]);
  const opened = useRef(stateNamed(page, args.state ?? "")?.first_line ?? 0);
  const [cursor, setCursor] = useState({ line: Math.max(1, opened.current), column: 1 });
  const [wrap, flipWrap] = useWrap();
  const viewer = useRef<Viewer | null>(null);
  const hasOpened = useRef(false);
  const picked = stateAtLine(states, cursor.line);
  const pick = (state: StateLine) => {
    viewer.current?.goTo(state.first_line);
    location.replace(machinePage(page.machine.name, DEFINITION_TAB, page, { state: state.name }));
  };
  const pickName = (name: string) => {
    const state = states.find((each) => each.name === name);
    if (state) pick(state);
  };
  if (!page.definition) return <p class={QUIET}>Its definition couldn't be read.</p>;
  const look = {
    text: page.definition,
    language: "json",
    label: `${page.machine.name}'s definition`,
    line: opened.current,
    needle: "",
    marks,
    wrap,
  };
  return (
    <section class={`${OV_PANEL} aa-sfn-definition ${OV_ENTER}`} aria-label="Its definition">
      <div class={`${OV_PANEL_HEAD} tw:items-center! tw:flex-wrap tw:mb-3!`}>
        <h2>Amazon States Language</h2>
        <Tools page={page} states={states} viewer={() => viewer.current} wrap={wrap} onWrap={flipWrap} />
      </div>
      <div class={states.length ? COLUMNS : ""}>
        {states.length ? <StatesList page={page} states={states} picked={picked?.name ?? ""} onPick={pick} /> : null}
        <div class="tw:flex tw:flex-col tw:gap-2 tw:min-w-0">
          <div class="aa-sfn-def-strip tw:min-h-[58px] tw:flex tw:flex-col tw:justify-between tw:gap-1 tw:text-[.84rem]">
            {picked ? (
              <StateStrip page={page} state={picked} onName={pickName} onGraph={() => onGraph(picked.name)} />
            ) : (
              <WorkflowStrip page={page} onName={pickName} />
            )}
          </div>
          <div class={`${EDITOR} ${HEIGHT}`}>
            <CodeView
              look={look}
              onLine={(line) => viewer.current?.goTo(line)}
              onName={() => undefined}
              onCursor={(line, column) => setCursor({ line, column })}
              onViewer={(made) => {
                viewer.current = made;
                if (made && !hasOpened.current) {
                  hasOpened.current = true;
                  made.goTo(opened.current);
                }
              }}
            />
          </div>
          <StatusLine language="json" cursor={cursor} lines={page.definition.split("\n").length} marks={marks} />
        </div>
      </div>
      {page.machine.role ? (
        <p class={`${QUIET} tw:mb-0`}>
          {"Runs as "}
          <code class="tw:text-[.78rem] tw:[overflow-wrap:anywhere]">{page.machine.role}</code>
        </p>
      ) : null}
    </section>
  );
}
