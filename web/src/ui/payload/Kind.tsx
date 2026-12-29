/**
 * What a payload is, in a word and in the colour its kind of file has: JSON, XML, a traceback...
 */

import { KIND_NAMES, type Payload, type PayloadKind } from "../../lib/payload/types";

const COLOURS: Record<PayloadKind, string> = {
  json: "tw:text-[var(--ft-data)]",
  lines: "tw:text-[var(--ft-data)]",
  xml: "tw:text-[var(--ft-model)]",
  yaml: "tw:text-[var(--ft-image)]",
  csv: "tw:text-[var(--ft-sheet)]",
  jwt: "tw:text-id",
  image: "tw:text-[var(--level-info)]",
  trace: "tw:text-bad",
  map: "tw:text-[var(--ft-table)]",
  list: "tw:text-[var(--ft-table)]",
  broken: "tw:text-bad",
  deep: "tw:text-warn",
  packed: "tw:text-warn",
  guarded: "tw:text-warn",
  binary: "tw:text-[var(--ft-code)]",
  text: "tw:text-[var(--ft-text)]",
};

export function Kind({ payload }: { payload: Payload }) {
  const { kind } = payload;
  return (
    <span class={`aa-pl-kind tw:font-sans tw:text-[.74rem] tw:font-semibold tw:whitespace-nowrap ${COLOURS[kind]}`}>
      {KIND_NAMES[kind]}
    </span>
  );
}
