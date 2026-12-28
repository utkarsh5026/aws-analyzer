/**
 * The Invoke tab of a Lambda function's page: run it with as many events as you like and watch every call. The inputs
 * are tabs over an editor (invoke/Inputs.tsx), sent one at a time or all together, whether or not others still run;
 * the calls are rows on one clock beside their logs (invoke/Monitor.tsx), kept by the server (invoke/useCalls.ts), so
 * they outlive a move to another tab; the answered call that's picked is drawn whole underneath
 * (invoke/CallDetails.tsx). The inputs are kept per function in localStorage. Opened from a step of a Step Functions
 * execution (its address names it), the event that step sent is an input of its own, and a call with it is compared with
 * how the step went (FromExecution.tsx).
 */

import { RotateCcw } from "lucide-preact";
import { useState } from "preact/hooks";
import {
  type InvokeAsked,
  type InvokeCall,
  type InvokeSetup,
  invokeAccessAddress,
  setupAddress,
} from "../../api/invoke";
import type { StepEvent } from "../../api/stepfunctions";
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { isSameEvent, openingQualifier, qualifierNote, stepEventAddress } from "../../lib/invokeAgain";
import { isUnanswered, shownCall } from "../../lib/invokeCalls";
import { type Inputs, keepInputs, keptInputs, putBack, withCallsInput } from "../../lib/invokeInputs";
import { overviewActionRoute } from "../../lib/overview";
import { Icon } from "../Icon";
import { JobCheck, useJobCheck } from "../JobCheck";
import { B_NOTE, GHOST, OV } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
import { Origin, ThenNow } from "./FromExecution";
import { CallDetails } from "./invoke/CallDetails";
import { InputsPanel, type Running } from "./invoke/Inputs";
import { Monitor } from "./invoke/Monitor";
import { useCalls } from "./invoke/useCalls";

const LATEST = "$LATEST";
/** Buttons, menus and boxes in the page's own type, not the browser's. */
const OWN_TYPE = "tw:[:where(&)_:is(button,select,input)]:[font-family:inherit]";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The inputs kept for this function, with the event the step sent opened when there is one. */
function openingInputs(name: string, setup: InvokeSetup, from: StepEvent | null): Inputs {
  const kept = keptInputs(name, setup.events, storage());
  return from ? withCallsInput(kept, from.state, from.event) : kept;
}

function Invoker(props: { service: Service; name: string; setup: InvokeSetup; from: StepEvent | null }) {
  const { service, name, setup, from } = props;
  const [inputs, setInputs] = useState<Inputs>(() => openingInputs(name, setup, from));
  const [stepInputId] = useState(inputs.open);
  const [running, setRunning] = useState<Running>({ qualifier: openingQualifier(setup, from), dryRun: false });
  const [picked, setPicked] = useState<number | null>(null);
  const { calls, problem, send, takeBack, clear } = useCalls(name);
  const qualifier = running.qualifier === LATEST ? "" : running.qualifier;
  const checking = useJobCheck(invokeAccessAddress(name, qualifier));

  const change = (next: Inputs) => {
    setInputs(next);
    keepInputs(name, next, storage());
  };
  /** A call made on its own is the one shown; calls that overlap are shown together. */
  const make = async (asked: InvokeAsked[]) => {
    const isAlone = asked.length === 1 && !calls.list.some(isUnanswered);
    const sent = await send(asked);
    if (sent.length) setPicked(isAlone ? (sent[0] ?? null) : null);
  };
  const again = (call: InvokeCall) =>
    make([{ label: call.label, event: call.event, qualifier: call.qualifier, dry_run: call.dry_run }]);
  const offered = new Set(service.commands.map((command) => command.name));
  const actions = {
    offered,
    run: (action: Action) => {
      const route = overviewActionRoute(name, action, service.commands);
      if (route) location.hash = route;
    },
  };
  const shown = shownCall(calls.list, picked);
  const stepInput = from ? inputs.list.find((each) => each.id === stepInputId) : undefined;
  const isStepsCall = shown?.label === stepInput?.name;
  return (
    <ActionsContext.Provider value={actions}>
      {from && stepInput ? (
        <Origin
          from={from}
          notes={[from.note, qualifierNote(setup, from)]}
          wasEdited={!isSameEvent(stepInput.event, from.event)}
          onReset={() => change(putBack(inputs, stepInput.id, from.event))}
        />
      ) : null}
      <InputsPanel
        setup={setup}
        inputs={inputs}
        onChange={change}
        running={running}
        onRunning={setRunning}
        calls={calls.list}
        checking={checking}
        onSend={(chosen) =>
          make(chosen.map((each) => ({ label: each.name, event: each.event, qualifier, dry_run: running.dryRun })))
        }
      />
      {running.dryRun || (calls.list.length && !checking.isBlocked) ? null : (
        <JobCheck checking={checking} verb="Call" />
      )}
      {problem ? <p class={`${B_NOTE} aa-b-warn`}>{problem}</p> : null}
      {calls.list.length ? (
        <Monitor
          name={name}
          calls={calls}
          timeout={setup.timeout_s}
          picked={picked}
          onPick={setPicked}
          onClear={clear}
          actions={{
            onEdit: (call) => change(withCallsInput(inputs, call.label, call.event)),
            onAgain: again,
            onTakeBack: (call) => takeBack(call.number),
          }}
        />
      ) : null}
      {from && isStepsCall && shown?.page && !shown.dry_run ? (
        <ThenNow from={from} page={shown.page} wasEdited={!isSameEvent(shown.event, from.event)} />
      ) : null}
      {shown?.page ? <CallDetails name={name} page={shown.page} offered={offered} /> : null}
    </ActionsContext.Provider>
  );
}

/** The Invoke tab of `name`'s page, with the event a step of an execution sent when `args` names one. */
export function InvokeTab({ service, name, args }: { service: Service; name: string; args: Record<string, string> }) {
  const read = useRead<InvokeSetup>(setupAddress(name));
  const sent = useRead<StepEvent>(stepEventAddress(args));
  const isReady = read.data && !sent.reading;
  return (
    <div class={`${OV} ${OWN_TYPE} aa-iv`}>
      {read.error ? <Trouble>{`Couldn't read what it runs: ${read.error}`}</Trouble> : null}
      {sent.error ? (
        <p class={`${B_NOTE} aa-b-warn aa-iv-no-event`}>{`The step's event isn't filled in: ${sent.error}`}</p>
      ) : null}
      {!isReady && (read.reading || sent.reading) ? (
        <Waiting service="lambda_functions">Reading its versions, aliases and recent runs…</Waiting>
      ) : null}
      {read.data && isReady ? (
        <>
          {Object.entries(read.data.errors).map(([part, code]) => (
            <p key={part} class={`${B_NOTE} aa-b-warn`}>{`Couldn't read its ${part} (${code}).`}</p>
          ))}
          <Invoker key={name} service={service} name={name} setup={read.data} from={sent.data} />
        </>
      ) : null}
      {read.data ? null : (
        <button type="button" class={`${GHOST} tw:w-fit`} onClick={read.readAgain} hidden={!read.error}>
          <Icon of={RotateCcw} />
          Read again
        </button>
      )}
    </div>
  );
}
