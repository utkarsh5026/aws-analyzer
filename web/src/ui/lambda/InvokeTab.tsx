/**
 * The Invoke tab of a Lambda function's page: run it with as many events as you like and watch every call. The inputs
 * are tabs over an editor (invoke/Inputs.tsx), sent one at a time or all together, whether or not others still run;
 * the calls are rows on one clock beside their logs (invoke/Monitor.tsx), kept by the server (invoke/useCalls.ts), so
 * they outlive a move to another tab; the answered call that's picked is drawn whole underneath
 * (invoke/CallDetails.tsx). The inputs are kept per function in localStorage.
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
import type { Service } from "../../api/types";
import { ActionsContext } from "../../blocks/actions";
import type { Action } from "../../blocks/types";
import { isUnanswered, shownCall } from "../../lib/invokeCalls";
import { type Inputs, keepInputs, keptInputs, withCallsInput } from "../../lib/invokeInputs";
import { overviewActionRoute } from "../../lib/overview";
import { Icon } from "../Icon";
import { JobCheck, useJobCheck } from "../JobCheck";
import { B_NOTE, GHOST, OV } from "../look";
import { Trouble } from "../nim/Said";
import { Waiting } from "../scenes/Scene";
import { useRead } from "../useRead";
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

function Invoker({ service, name, setup }: { service: Service; name: string; setup: InvokeSetup }) {
  const [inputs, setInputs] = useState<Inputs>(() => keptInputs(name, setup.events, storage()));
  const [running, setRunning] = useState<Running>({ qualifier: setup.qualifiers[0]?.name ?? LATEST, dryRun: false });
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
  return (
    <ActionsContext.Provider value={actions}>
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
      {shown?.page ? <CallDetails name={name} page={shown.page} offered={offered} /> : null}
    </ActionsContext.Provider>
  );
}

/** The Invoke tab of `name`'s page. */
export function InvokeTab({ service, name }: { service: Service; name: string }) {
  const read = useRead<InvokeSetup>(setupAddress(name));
  return (
    <div class={`${OV} ${OWN_TYPE} aa-iv`}>
      {read.error ? <Trouble>{`Couldn't read what it runs: ${read.error}`}</Trouble> : null}
      {!read.data && read.reading ? (
        <Waiting service="lambda_functions">Reading its versions, aliases and recent runs…</Waiting>
      ) : null}
      {read.data ? (
        <>
          {Object.entries(read.data.errors).map(([part, code]) => (
            <p key={part} class={`${B_NOTE} aa-b-warn`}>{`Couldn't read its ${part} (${code}).`}</p>
          ))}
          <Invoker key={name} service={service} name={name} setup={read.data} />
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
