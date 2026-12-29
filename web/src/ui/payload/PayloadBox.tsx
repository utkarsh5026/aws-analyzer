/**
 * A payload with its tools: how it was unwrapped, whether to see it read, as its source or as it's stored, a copy, and
 * under it the Python that reaches the value picked, with the value itself and the other items that hold it.
 */

import { ArrowRight, Check, Copy, Search } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useCopied } from "../../blocks/actions";
import type { Home } from "../../lib/links";
import { sourceOf } from "../../lib/payload/detect";
import { pythonFor, withImports } from "../../lib/payload/python";
import { hasParts, type Payload } from "../../lib/payload/types";
import { humanSize } from "../../lib/progress";
import { CodeText } from "../Coloured";
import { Icon } from "../Icon";
import { GHOST, SEG } from "../look";
import { PlainText, SourceLines } from "./Lines";
import { PayloadLook } from "./PayloadLook";
import { type PickedValue, type Reading, ReadingContext } from "./reading";
import type { Notes } from "./Tree";

const SHORT_CHARS = 4_000;
const FRAME = "aa-pl-box tw:border tw:border-line tw:rounded-xl tw:bg-surface tw:min-w-0";
const BODY = "aa-pl-body tw:py-3 tw:px-3.5 tw:overflow-auto tw:max-h-[max(420px,calc(100vh_-_360px))]";
const BAR = [
  "aa-pl-reach tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:min-h-11 tw:py-2 tw:px-3.5 tw:border-t tw:border-line",
  "tw:bg-paper tw:rounded-b-xl tw:text-[.84rem]",
].join(" ");

type Look = "read" | "source" | "stored";
const LOOKS: { key: Look; label: string }[] = [
  { key: "read", label: "Read" },
  { key: "source", label: "Source" },
  { key: "stored", label: "As stored" },
];
/** Kinds whose source is what Read shows, or that have none. */
const WITHOUT_SOURCE = new Set(["image", "broken", "binary", "deep", "guarded", "packed", "text"]);

/** A button that works out what it copies when it's pressed. */
export function CopyLater({ label, text }: { label: string; text: () => string }) {
  const [copied, copy] = useCopied();
  return (
    <button type="button" class={GHOST} onClick={() => copy(text())}>
      <Icon of={copied ? Check : Copy} />
      {copied ? "Copied" : label}
    </button>
  );
}

/** How it was unwrapped, when it was: 'base64 → gzip → JSON'. */
function Unwrapped({ payload }: { payload: Payload }) {
  const { steps, grew } = payload;
  if (steps.length < 2) return null;
  return (
    <span class="aa-pl-how tw:flex tw:flex-wrap tw:items-center tw:gap-1.5 tw:text-[.82rem] tw:text-muted">
      Unwrapped
      {steps.map((step, at) => (
        <span key={at} class="tw:inline-flex tw:items-center tw:gap-1.5">
          {at ? <Icon of={ArrowRight} size={12} alone /> : null}
          <span class="tw:text-ink">{step}</span>
        </span>
      ))}
      {grew ? <span>{`${humanSize(grew.stored)} stored, ${humanSize(grew.opened)} opened`}</span> : null}
    </span>
  );
}

function ReachBar({ picked, onFind }: { picked: PickedValue | null; onFind: ((text: string) => void) | undefined }) {
  if (!picked)
    return (
      <div class="tw:px-3.5 tw:pb-2.5 tw:text-[.8rem]">
        <span class="tw:text-muted">
          {`Click any value for the Python that reaches it${onFind ? ", or to find items like it" : ""}.`}
        </span>
      </div>
    );
  const python = pythonFor(picked.payload, picked.path);
  const { value } = picked;
  const text = () => (hasParts(value) ? JSON.stringify(value, null, 2) : String(value));
  const isFindable = onFind && !hasParts(value) && value !== null && value !== "";
  return (
    <div class={BAR}>
      <code class="tw:flex-1 tw:min-w-60 tw:text-[.8rem] tw:whitespace-pre-wrap tw:[overflow-wrap:anywhere]">
        <CodeText text={python} language="python" />
      </code>
      <CopyLater label="Copy Python" text={() => withImports(python)} />
      <CopyLater label="Copy value" text={text} />
      {isFindable ? (
        <button type="button" class={GHOST} onClick={() => onFind(String(value))}>
          <Icon of={Search} />
          Items with this
        </button>
      ) : null}
    </div>
  );
}

interface PayloadBoxProps {
  payload: Payload;
  /** What's stored, as text; the source when there's nothing else to it. */
  stored: () => string;
  words?: string;
  home?: Home;
  remembersAs: string;
  notes?: Notes;
  onFind?: (text: string) => void;
  /** More tools for the row above it. */
  tools?: ComponentChildren;
  /** Drawn in place of the payload, a comparison say. */
  instead?: ComponentChildren;
  onLook?: () => void;
}

const NO_HOME: Home = { region: "", account: "" };

export function PayloadBox(props: PayloadBoxProps) {
  const { payload, stored, words = "", home = NO_HOME, remembersAs, notes, onFind, tools, instead, onLook } = props;
  const [look, setLook] = useState<Look>("read");
  const [picked, setPicked] = useState<PickedValue | null>(null);
  useEffect(() => setPicked(null), [payload]);
  const isWrapped = payload.steps.length > 1;
  const looks = LOOKS.filter(({ key }) => {
    if (key === "stored") return isWrapped;
    return key !== "source" || !WITHOUT_SOURCE.has(payload.kind);
  });
  const shown = looks.some(({ key }) => key === look) ? look : "read";
  const isShort = useMemo(() => (payload.text || JSON.stringify(payload.value ?? "")).length < SHORT_CHARS, [payload]);
  const reading: Reading = { words, picked, onPick: setPicked, home, remembersAs, isShort };
  const press = (key: Look) => {
    setLook(key);
    onLook?.();
  };
  return (
    <ReadingContext.Provider value={reading}>
      <div class={FRAME}>
        <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:py-2 tw:px-3 tw:border-b tw:border-line">
          {looks.length > 1 ? (
            <fieldset class={SEG} aria-label="How to show it">
              {looks.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  class={!instead && key === shown ? "aa-on" : ""}
                  aria-pressed={!instead && key === shown}
                  onClick={() => press(key)}
                >
                  {label}
                </button>
              ))}
            </fieldset>
          ) : null}
          <Unwrapped payload={payload} />
          <span class="tw:ml-auto" />
          {tools}
          <CopyLater label="Copy" text={() => (shown === "stored" ? stored() : sourceOf(payload) || stored())} />
        </div>
        <div class={BODY} key={instead ? "instead" : shown}>
          {instead ?? null}
          {!instead && shown === "read" ? <PayloadLook payload={payload} {...(notes ? { notes } : {})} /> : null}
          {!instead && shown === "source" ? <SourceLines payload={payload} /> : null}
          {!instead && shown === "stored" ? <PlainText text={stored()} /> : null}
        </div>
        {!instead && shown === "read" && payload.value !== undefined ? (
          <ReachBar picked={picked} onFind={onFind} />
        ) : null}
      </div>
    </ReadingContext.Provider>
  );
}
