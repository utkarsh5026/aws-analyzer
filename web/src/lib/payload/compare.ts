/**
 * Two payloads value by value. The same thing often sits deeper in one of them (an order, and the event that carries it),
 * so both are lined up at the depth where they share the most names before they're compared.
 */

import { hasParts, type Payload, type Plain, pathKey } from "./types";

const VALUES_MOST = 5_000;
const LIFTS_MOST = 30;
const STEP = ".";

/** Every plain value in a payload by its dotted path, what's inside its texts too. */
export function flatten(payload: Payload, before = ""): Map<string, string> {
  const flat = new Map<string, string>();
  const visit = (value: Plain, path: string[]) => {
    if (flat.size >= VALUES_MOST) return;
    const inner = payload.inner.get(pathKey(path));
    const name = `${before}${path.join(STEP)}`;
    if (inner?.value !== undefined) {
      for (const [key, each] of flatten(inner, `${name}${STEP}`)) flat.set(key, each);
    } else if (hasParts(value) && Object.keys(value).length) {
      for (const [key, each] of Object.entries(value)) visit(each, [...path, key]);
    } else flat.set(name, hasParts(value) ? (Array.isArray(value) ? "[]" : "{}") : String(value));
  };
  if (payload.value !== undefined) visit(payload.value, []);
  return flat;
}

/** The depths a payload could be lined up at: none, and each map its values sit in. */
function liftsOf(flat: Map<string, string>): string[] {
  const lifts = new Set([""]);
  for (const name of flat.keys()) {
    const steps = name.split(STEP);
    for (let depth = 1; depth < steps.length && lifts.size < LIFTS_MOST; depth++) {
      if (/^\d+$/.test(steps[depth - 1] as string)) break;
      lifts.add(`${steps.slice(0, depth).join(STEP)}${STEP}`);
    }
  }
  return [...lifts];
}

function sharedNames(one: Map<string, string>, other: Map<string, string>, from: string, to: string): number {
  let shared = 0;
  for (const name of one.keys()) if (name.startsWith(from) && other.has(to + name.slice(from.length))) shared++;
  return shared;
}

export interface LinedUp {
  from: string;
  to: string;
  shared: number;
}

/** Where two payloads share the most names; the shallowest such place. */
export function lineUp(one: Map<string, string>, other: Map<string, string>): LinedUp {
  let best: LinedUp = { from: "", to: "", shared: sharedNames(one, other, "", "") };
  for (const from of liftsOf(one)) {
    for (const to of liftsOf(other)) {
      const shared = sharedNames(one, other, from, to);
      if (shared > best.shared) best = { from, to, shared };
    }
  }
  return best;
}

export interface ComparedValue {
  name: string;
  one: string | null;
  other: string | null;
}

export interface Comparison {
  changed: ComparedValue[];
  onlyInOne: ComparedValue[];
  same: number;
}

/** What differs between two payloads. */
export function compare(one: Payload, other: Payload): Comparison {
  const [left, right] = [flatten(one), flatten(other)];
  const { from, to } = lineUp(left, right);
  const comparison: Comparison = { changed: [], onlyInOne: [], same: 0 };
  const seen = new Set<string>();
  for (const [name, value] of left) {
    const isLinedUp = name.startsWith(from);
    const there = isLinedUp ? to + name.slice(from.length) : name;
    const match = isLinedUp ? right.get(there) : undefined;
    if (match === undefined) comparison.onlyInOne.push({ name, one: value, other: null });
    else {
      seen.add(there);
      if (match === value) comparison.same++;
      else comparison.changed.push({ name: name.slice(from.length), one: value, other: match });
    }
  }
  for (const [name, value] of right) if (!seen.has(name)) comparison.onlyInOne.push({ name, one: null, other: value });
  return comparison;
}
