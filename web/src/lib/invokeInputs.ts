/**
 * The Invoke tab's inputs, pure: the events a function is tried with, each under a name of its own in a tab, kept per
 * function in localStorage between visits.
 */

import type { StartingEvent } from "../api/invoke";

const INPUTS_PREFIX = "aa-iv-inputs:";
/** Where the one event was kept before there were several. */
const ONE_EVENT_PREFIX = "aa-iv:";
const NAME_MOST = 40;
const EMPTY_EVENT = "{}";

export interface InvokeInput {
  id: number;
  name: string;
  event: string;
  /** The user named it, so picking another event to start from leaves its name alone. */
  isNamed: boolean;
}

export interface Inputs {
  list: InvokeInput[];
  /** The ID of the one in the editor. */
  open: number;
}

/** `wanted`, or 'wanted 2', 'wanted 3' ... when another input has it already. */
export function freeName(inputs: Inputs, wanted: string, except = 0): string {
  const taken = new Set(inputs.list.filter((each) => each.id !== except).map((each) => each.name));
  const name = wanted.trim().slice(0, NAME_MOST) || "Input";
  let number = 1;
  let tried = name;
  while (taken.has(tried)) {
    number += 1;
    tried = `${name} ${number}`;
  }
  return tried;
}

export function openInput(inputs: Inputs): InvokeInput {
  return (inputs.list.find((each) => each.id === inputs.open) ?? inputs.list[0]) as InvokeInput;
}

/** A new input after the others, opened. */
export function withInput(inputs: Inputs, name: string, event = EMPTY_EVENT): Inputs {
  const id = Math.max(0, ...inputs.list.map((each) => each.id)) + 1;
  const input = { id, name: freeName(inputs, name), event, isNamed: false };
  return { list: [...inputs.list, input], open: id };
}

export function withoutInput(inputs: Inputs, id: number): Inputs {
  if (inputs.list.length < 2) return inputs;
  const at = inputs.list.findIndex((each) => each.id === id);
  const list = inputs.list.filter((each) => each.id !== id);
  const beside = list[Math.min(at, list.length - 1)] as InvokeInput;
  return { list, open: inputs.open === id ? beside.id : inputs.open };
}

function changed(inputs: Inputs, id: number, change: Partial<InvokeInput>): Inputs {
  return { ...inputs, list: inputs.list.map((each) => (each.id === id ? { ...each, ...change } : each)) };
}

/** The open input with this event; one the user hasn't named takes `name` too, when there is one. */
export function withEvent(inputs: Inputs, event: string, name = ""): Inputs {
  const input = openInput(inputs);
  const renamed = name && !input.isNamed ? freeName(inputs, name, input.id) : input.name;
  return changed(inputs, input.id, { event, name: renamed });
}

/** The input under another name; an empty one leaves it as it is. */
export function renamed(inputs: Inputs, id: number, name: string): Inputs {
  if (!name.trim()) return inputs;
  return changed(inputs, id, { name: freeName(inputs, name, id), isNamed: true });
}

/** The input `id` with this event, opened: a step's event put back as it was sent. */
export function putBack(inputs: Inputs, id: number, event: string): Inputs {
  return { ...changed(inputs, id, { event }), open: id };
}

/** The input a call was sent with opened again, or put back as a new one when its event has been edited since. */
export function withCallsInput(inputs: Inputs, label: string, event: string): Inputs {
  const same = inputs.list.filter((each) => each.event === event);
  const found = same.find((each) => each.name === label) ?? same[0];
  return found ? { ...inputs, open: found.id } : withInput(inputs, label, event);
}

function isInput(value: unknown): value is InvokeInput {
  const input = value as InvokeInput | null;
  return typeof input?.id === "number" && typeof input.name === "string" && typeof input.event === "string";
}

function readInputs(text: string | null): Inputs | null {
  if (!text) return null;
  const kept = JSON.parse(text) as Partial<Inputs> | null;
  const list = Array.isArray(kept?.list) ? kept.list.filter(isInput) : [];
  return list.length ? { list, open: Number(kept?.open) } : null;
}

/** The inputs kept for this function; else one with the event typed last, or the first event offered. */
export function keptInputs(name: string, events: StartingEvent[], storage: Pick<Storage, "getItem"> | null): Inputs {
  const first = events[0];
  const start = (label: string, event: string) => withInput({ list: [], open: 0 }, label, event);
  try {
    const kept = readInputs(storage?.getItem(INPUTS_PREFIX + name) ?? null);
    if (kept) return kept;
    const typed = storage?.getItem(ONE_EVENT_PREFIX + name);
    if (typed) return start("Last event", typed);
  } catch {
    return start(first?.label ?? "Input", first?.event ?? EMPTY_EVENT);
  }
  return start(first?.label ?? "Input", first?.event ?? EMPTY_EVENT);
}

export function keepInputs(name: string, inputs: Inputs, storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(INPUTS_PREFIX + name, JSON.stringify(inputs));
  } catch {
    return;
  }
}
