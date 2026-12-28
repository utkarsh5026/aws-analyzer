/**
 * The Invoke tab's inputs: the events the function is tried with, each in a tab of its own with how its newest call
 * went, the open one in the editor (or taken from a .json file), and beside it what to run and the buttons that send
 * the open input or all of them. Calls under way don't stop the next one.
 */

import { Check, CircleAlert, Pencil, Play, Plus, ShieldCheck, Upload, X } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { InvokeCall, InvokeSetup } from "../../../api/invoke";
import { byteWords, checkEvent, eventFileProblem, eventFileText, formatEvent } from "../../../lib/invoke";
import { callTone, isUnanswered, onceAClick } from "../../../lib/invokeCalls";
import {
  type Inputs,
  type InvokeInput,
  openInput,
  renamed,
  withEvent,
  withInput,
  withoutInput,
} from "../../../lib/invokeInputs";
import { Icon } from "../../Icon";
import { type JobChecking, TryAnyway } from "../../JobCheck";
import { JsonEditor } from "../../JsonEditor";
import { CHIP, GHOST, OV_ENTER, SPIN, SR } from "../../look";
import { BUTTON, whole } from "../../overview/Parts";

const EVENTS = "aa-iv-events tw:border-0 tw:p-0 tw:mx-0 tw:mt-0 tw:flex tw:flex-wrap tw:gap-1.5 tw:mb-2.5";
const EDITOR_LINE = "aa-iv-check tw:flex tw:items-center tw:gap-2 tw:mt-1.5 tw:text-[.8rem] tw:text-muted";
const RUN_SIDE = "aa-iv-run tw:flex tw:flex-col tw:gap-3 tw:text-[.84rem]";
const PICK = [
  "aa-iv-pick tw:w-full tw:py-1.5 tw:px-2 tw:border tw:border-line-2 tw:rounded-lg tw:bg-surface tw:text-ink",
  "tw:text-[.84rem]",
].join(" ");
const WARNING = [
  "aa-iv-warning tw:flex tw:gap-2 tw:items-start tw:m-0 tw:py-2 tw:px-2.5 tw:rounded-lg tw:text-[.8rem]",
  "tw:bg-warn-soft tw:text-ink tw:[&_svg]:text-warn tw:[&_svg]:flex-none tw:[&_svg]:mt-0.5",
].join(" ");
const GO = `${BUTTON} aa-primary aa-iv-go tw:justify-center tw:py-2 tw:disabled:opacity-50 tw:disabled:cursor-default`;
const PANEL = "aa-iv-composer tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:overflow-hidden";
const TABS = [
  "aa-iv-inputs tw:flex tw:flex-wrap tw:items-center tw:gap-0.5 tw:pt-2 tw:px-3 tw:bg-paper",
  "tw:[border-bottom:1px_solid_var(--line)]",
].join(" ");
const TAB = [
  "aa-iv-input tw:inline-flex tw:items-center tw:-mb-px tw:pr-2 tw:rounded-t-lg tw:border tw:border-transparent",
  "tw:border-b-0 tw:text-muted tw:hover:text-ink tw:[&.aa-on]:bg-surface tw:[&.aa-on]:border-line tw:[&.aa-on]:text-ink",
].join(" ");
const TAB_BUTTON = [
  "tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1.5 tw:pl-3 tw:pr-1 tw:border-0 tw:bg-transparent tw:text-inherit",
  "tw:text-[.86rem] tw:font-medium tw:cursor-pointer",
].join(" ");
const TAB_TOOL = [
  "tw:inline-flex tw:p-1 tw:border-0 tw:rounded-sm tw:bg-transparent tw:text-muted tw:cursor-pointer",
  "tw:hover:text-ink tw:hover:bg-paper-2",
].join(" ");
const NAME_BOX = [
  "aa-iv-name tw:w-36 tw:my-1 tw:ml-2 tw:py-0.5 tw:px-1.5 tw:border tw:border-line-2 tw:rounded-sm tw:bg-surface",
  "tw:text-ink tw:text-[.86rem]",
].join(" ");
const BODY = "tw:grid tw:grid-cols-[minmax(0,1fr)_230px] tw:gap-4.5 tw:py-3.5 tw:px-4.5";

/** What to run, and whether only to check that it may be. */
export interface Running {
  qualifier: string;
  dryRun: boolean;
}

/** How the input's newest call stands, as a small mark on its tab. */
function LastCall({ call }: { call: InvokeCall | undefined }) {
  if (!call || call.state === "cancelled") return null;
  if (isUnanswered(call)) {
    return (
      <span class="tw:inline-flex" title="Running">
        <span class={`${SPIN} tw:w-3! tw:h-3!`} />
        <span class={SR}>running</span>
      </span>
    );
  }
  const isBad = callTone(call) === "bad";
  return (
    <span class={`tw:inline-flex ${isBad ? "tw:text-bad" : "tw:text-ok"}`} title={call.page?.verdict.headline}>
      <Icon of={isBad ? X : Check} size={13} alone />
      <span class={SR}>{isBad ? "failed" : "worked"}</span>
    </span>
  );
}

function InputTab(props: {
  input: InvokeInput;
  isOpen: boolean;
  call: InvokeCall | undefined;
  canClose: boolean;
  onOpen: () => void;
  onRename: (name: string) => void;
  onClose: () => void;
}) {
  const { input, isOpen } = props;
  const [isNaming, setNaming] = useState(false);
  if (isNaming) {
    const finish = (name: string) => {
      setNaming(false);
      props.onRename(name);
    };
    return (
      <div class={`${TAB} aa-on`}>
        <input
          class={NAME_BOX}
          aria-label="The input's name"
          defaultValue={input.name}
          maxLength={40}
          ref={(box) => box?.focus()}
          onBlur={(event) => finish(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(event.currentTarget.value);
            if (event.key === "Escape") setNaming(false);
          }}
        />
      </div>
    );
  }
  return (
    <div class={`${TAB}${isOpen ? " aa-on" : ""}`}>
      <button
        type="button"
        class={TAB_BUTTON}
        aria-pressed={isOpen}
        onClick={props.onOpen}
        onDblClick={() => setNaming(true)}
      >
        <LastCall call={props.call} />
        {input.name}
      </button>
      {isOpen ? (
        <button
          type="button"
          class={`${TAB_TOOL} aa-iv-rename`}
          aria-label={`Rename ${input.name}`}
          title="Rename"
          onClick={() => setNaming(true)}
        >
          <Icon of={Pencil} size={12} alone />
        </button>
      ) : null}
      {isOpen && props.canClose ? (
        <button
          type="button"
          class={`${TAB_TOOL} aa-iv-close`}
          aria-label={`Close ${input.name}`}
          title="Close"
          onClick={props.onClose}
        >
          <Icon of={X} size={13} alone />
        </button>
      ) : null}
    </div>
  );
}

function InputTabs({ inputs, calls, onChange }: InputsProps) {
  const newestCall = (input: InvokeInput) => calls.filter((call) => call.label === input.name).at(-1);
  return (
    <div class={TABS}>
      {inputs.list.map((input) => (
        <InputTab
          key={input.id}
          input={input}
          isOpen={input.id === inputs.open}
          call={newestCall(input)}
          canClose={inputs.list.length > 1}
          onOpen={() => onChange({ ...inputs, open: input.id })}
          onRename={(name) => onChange(renamed(inputs, input.id, name))}
          onClose={() => onChange(withoutInput(inputs, input.id))}
        />
      ))}
      <button
        type="button"
        class={`${TAB_BUTTON} aa-iv-new tw:text-muted! tw:hover:text-ink!`}
        onClick={() => onChange(withInput(inputs, "Input"))}
      >
        <Icon of={Plus} size={13} alone />
        New input
      </button>
    </div>
  );
}

function EventChips({ setup, onPick }: { setup: InvokeSetup; onPick: (event: string, name: string) => void }) {
  return (
    <fieldset class={EVENTS}>
      <legend class={SR}>Start from</legend>
      {setup.events.map((each) => (
        <button
          key={each.label}
          type="button"
          class={`${CHIP} aa-iv-event${each.kind === "failed" ? " aa-kb-chip-bad" : ""}`}
          title={each.note}
          onClick={() => onPick(each.event, each.label)}
        >
          {each.label}
        </button>
      ))}
    </fieldset>
  );
}

/** The event from a file the user picked or dropped: its text, or why it can't be, and which file it came from. */
function useEventFile(most: number, onEvent: (event: string) => void) {
  const [problem, setProblem] = useState("");
  const [fileName, setFileName] = useState("");
  const load = async (file: File | undefined) => {
    if (!file) return;
    const refused = eventFileProblem(file.name, file.size, most);
    setProblem(refused);
    setFileName(refused ? "" : file.name);
    if (refused) return;
    try {
      onEvent(eventFileText(await file.text()));
    } catch (failure) {
      const said = failure instanceof Error ? failure.message : String(failure);
      setProblem(`Couldn't read ${file.name}: ${said}`);
      setFileName("");
    }
  };
  const forget = () => {
    setProblem("");
    setFileName("");
  };
  return { problem, fileName, load, forget };
}

/** The button that picks a .json file, its input hidden behind it. */
function UploadButton({ onFile }: { onFile: (file: File | undefined) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".json,application/json,.txt,text/plain"
        class={SR}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          onFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <button
        type="button"
        class={`${GHOST} aa-iv-upload tw:ml-auto`}
        title="Send a JSON file as the event (or drop one on the editor)"
        onClick={() => input.current?.click()}
      >
        <Icon of={Upload} size={13} />
        Upload .json
      </button>
    </>
  );
}

interface InputsProps {
  setup: InvokeSetup;
  inputs: Inputs;
  onChange: (inputs: Inputs) => void;
  running: Running;
  onRunning: (running: Running) => void;
  calls: InvokeCall[];
  checking: JobChecking;
  onSend: (inputs: InvokeInput[]) => void;
}

function EventEditor({ setup, inputs, onChange, onSubmit }: InputsProps & { onSubmit: () => void }) {
  const input = openInput(inputs);
  const check = checkEvent(input.event, setup.max_event_bytes);
  const file = useEventFile(setup.max_event_bytes, (event) => onChange(withEvent(inputs, event)));
  const edit = (event: string, name = "") => {
    file.forget();
    onChange(withEvent(inputs, event, name));
  };
  return (
    <div class="tw:min-w-0">
      <EventChips setup={setup} onPick={edit} />
      <JsonEditor
        hook="aa-iv-editor tw:h-[180px]!"
        label="The event to send, as JSON"
        value={input.event}
        isBad={!check.ok || Boolean(file.problem)}
        onChange={(event) => edit(event)}
        onSubmit={onSubmit}
        onFile={file.load}
      />
      <p class={`${EDITOR_LINE} tw:mb-0`}>
        {file.problem ? (
          <span class="tw:text-bad">{file.problem}</span>
        ) : check.ok ? (
          <span>
            {`JSON · ${byteWords(check.bytes)}${input.event.trim() ? "" : " (sends {})"}`}
            {file.fileName ? ` · from ${file.fileName}` : ""}
          </span>
        ) : (
          <span class="tw:text-bad">{file.fileName ? `${file.fileName}: ${check.problem}` : check.problem}</span>
        )}
        <UploadButton onFile={file.load} />
        <button type="button" class={GHOST} onClick={() => edit(formatEvent(input.event))}>
          Tidy
        </button>
        <span class="tw:text-[.74rem]">Ctrl Enter sends</span>
      </p>
    </div>
  );
}

function RunSide(props: InputsProps & { onSubmit: () => void; isStopped: boolean; isBlocked: boolean }) {
  const { setup, inputs, running, onRunning } = props;
  const canSend = (input: InvokeInput) => checkEvent(input.event, setup.max_event_bytes).ok;
  const input = openInput(inputs);
  const isOpenReady = canSend(input);
  const areAllReady = inputs.list.every(canSend);
  return (
    <div class={RUN_SIDE}>
      <select
        class={PICK}
        aria-label="What to run"
        value={running.qualifier}
        onChange={(event) => onRunning({ ...running, qualifier: event.currentTarget.value })}
      >
        {setup.qualifiers.map((each) => (
          <option key={each.name} value={each.name}>
            {each.kind === "alias" ? `${each.name} → version ${each.version}` : each.name}
          </option>
        ))}
      </select>
      <button type="button" class={GO} disabled={!isOpenReady || props.isStopped} onClick={onceAClick(props.onSubmit)}>
        <Icon of={Play} size={14} />
        <span class="tw:truncate">{running.dryRun ? "Check" : `Invoke with ${input.name}`}</span>
      </button>
      {inputs.list.length > 1 && !running.dryRun ? (
        <button
          type="button"
          class={`${BUTTON} aa-iv-all tw:justify-center`}
          disabled={!areAllReady || props.isStopped}
          title={areAllReady ? "" : "One of the inputs isn't JSON yet"}
          onClick={onceAClick(() => props.onSend(inputs.list))}
        >
          {`Invoke all ${inputs.list.length} inputs`}
        </button>
      ) : null}
      {props.isBlocked && isOpenReady ? <TryAnyway onClick={() => props.onSend([input])} /> : null}
      <label class="aa-iv-dry tw:flex tw:items-center tw:gap-2">
        <input
          type="checkbox"
          checked={running.dryRun}
          onChange={(event) => onRunning({ ...running, dryRun: event.currentTarget.checked })}
        />
        Only check I'm allowed (dry run)
      </label>
      {running.dryRun ? (
        <p class={`${WARNING} tw:bg-paper!`}>
          <Icon of={ShieldCheck} size={14} />
          Lambda checks your permission and runs nothing.
        </p>
      ) : (
        <p class={WARNING}>
          <Icon of={CircleAlert} size={14} />
          Each call runs it for real: whatever it writes, sends or calls happens, and is billed.
        </p>
      )}
      <p class="tw:m-0 tw:text-muted tw:text-[.76rem]">
        {`Times out after ${setup.timeout_s} s · ${whole(setup.memory_mb)} MB · ${setup.runtime || "container"} · ${setup.architecture}`}
      </p>
    </div>
  );
}

export function InputsPanel(props: InputsProps) {
  const { checking, running } = props;
  const isBlocked = !running.dryRun && checking.isBlocked;
  const isStopped = isBlocked || (!running.dryRun && checking.isChecking);
  const input = openInput(props.inputs);
  const submit = () => {
    if (!isStopped && checkEvent(input.event, props.setup.max_event_bytes).ok) props.onSend([input]);
  };
  return (
    <section class={`${PANEL} ${OV_ENTER}`} aria-label="Inputs">
      <InputTabs {...props} />
      <div class={BODY}>
        <EventEditor key={input.id} {...props} onSubmit={submit} />
        <RunSide {...props} onSubmit={submit} isStopped={isStopped} isBlocked={isBlocked} />
      </div>
    </section>
  );
}
