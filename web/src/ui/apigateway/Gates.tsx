/**
 * The six gates a call goes through, in the order it meets them: address, firewall, sign-in, limits, backend, answer.
 * Each is a button in the colour of how the calls got on there, and Nim explains the one picked in plain words. While a
 * test call is under way Nim walks along them itself, waits at the backend, and ends where the call did.
 */

import type { LucideIcon } from "lucide-preact";
import { Gauge, KeyRound, MapPin, Reply, Server, Shield } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { GateStep } from "../../api/apiChecks";
import { moodAtGate, stopIndex, tellingGate } from "../../lib/apiChecks";
import type { Mood } from "../../lib/nim";
import { Icon } from "../Icon";
import { NimToken } from "../nim/Token";
import { prefersStillness } from "../stillness";
import { NimNote } from "./NimNote";
import { PANEL, PANEL_HEAD } from "./TabParts";

const PERCENT = 100;
const STEP_MS = 380;
const NIM_SIZE = 34;
/** The gate Nim waits at while the backend works: the last before the answer. */
const BACKEND_PLACE = 4;

const ICONS: Record<string, LucideIcon> = {
  address: MapPin,
  firewall: Shield,
  signin: KeyRound,
  limits: Gauge,
  backend: Server,
  answer: Reply,
};

const ROW = "aa-gates tw:relative tw:grid tw:grid-cols-6 tw:m-0 tw:p-0 tw:list-none";
const GATE = [
  "aa-gate tw:relative tw:flex tw:flex-col tw:items-center tw:gap-1 tw:w-full tw:border-0 tw:bg-transparent tw:py-1.5",
  "tw:px-1 tw:rounded-lg tw:text-center tw:text-ink tw:font-sans tw:cursor-pointer tw:min-w-0",
  "tw:hover:bg-paper tw:aria-pressed:bg-paper-2 tw:focus-visible:[outline:2px_solid_var(--focus)]",
].join(" ");
const MARK = [
  "tw:relative tw:z-1 tw:grid tw:place-items-center tw:w-9.5 tw:h-9.5 tw:rounded-full tw:border-2",
  "tw:border-line-2 tw:bg-surface tw:text-muted",
  "tw:[.aa-gate-ok_&]:border-ok tw:[.aa-gate-ok_&]:text-ok",
  "tw:[.aa-gate-bad_&]:border-bad tw:[.aa-gate-bad_&]:bg-bad tw:[.aa-gate-bad_&]:text-surface",
  "tw:[.aa-gate-warn_&]:border-warn tw:[.aa-gate-warn_&]:bg-warn-soft tw:[.aa-gate-warn_&]:text-warn",
  "tw:[.aa-gate-skip_&]:border-dashed tw:[.aa-gate-skip_&]:opacity-60",
].join(" ");
const WORDS = [
  "tw:text-[.78rem] tw:leading-snug tw:text-muted tw:max-w-full tw:wrap-anywhere",
  "tw:[.aa-gate-bad_&]:text-bad tw:[.aa-gate-warn_&]:text-warn",
].join(" ");
const LINK = "tw:absolute tw:top-[25px] tw:h-0.5 tw:bg-line-2";
const WALKER = [
  "aa-trip-lane tw:pointer-events-none tw:z-2 tw:w-1/6 tw:-top-7!",
  "tw:motion-safe:[transition:translate_.36s_cubic-bezier(.4,0,.3,1)]",
].join(" ");

/** Where Nim stands on the way, and how it feels there; null while no call is being followed. */
export interface Walk {
  at: number;
  mood: Mood;
  tone: string;
}

/**
 * Nim's walk with a test call: a gate at a time while it's `sending`, waiting at the backend, then on to where `steps`
 * say it stopped. Under reduced motion it's just there.
 */
export function useWalk(sending: boolean, steps: GateStep[] | null): Walk | null {
  const [at, setAt] = useState(0);
  const end = steps ? stopIndex(steps) : BACKEND_PLACE;
  const goal = sending || !steps ? BACKEND_PLACE : end;
  useEffect(() => {
    if (sending) setAt(0);
  }, [sending]);
  useEffect(() => {
    if (!sending && !steps) return;
    if (at === goal) return;
    if (prefersStillness()) {
      setAt(goal);
      return;
    }
    const step = window.setTimeout(() => setAt((place) => place + Math.sign(goal - place)), STEP_MS);
    return () => window.clearTimeout(step);
  }, [sending, steps, at, goal]);
  if (!sending && !steps) return null;
  const state = steps?.[end]?.state ?? "";
  const hasArrived = !sending && at === end;
  return { at, mood: hasArrived ? moodAtGate(state) : "working", tone: hasArrived ? state : "" };
}

function Walker({ walk }: { walk: Walk }) {
  return (
    <span class={WALKER} style={{ translate: `${walk.at * PERCENT}% 0` }} aria-hidden="true">
      <b class={walk.tone ? `aa-tone-${walk.tone}` : "aa-mood-work"}>
        <NimToken mood={walk.mood} size={NIM_SIZE} />
      </b>
    </span>
  );
}

function Gate({ step, isPicked, onPick }: { step: GateStep; isPicked: boolean; onPick: () => void }) {
  return (
    <li class={`aa-gate-${step.state || "none"} tw:min-w-0`}>
      <button type="button" class={GATE} aria-pressed={isPicked} title={`What ${step.name} does`} onClick={onPick}>
        <span class={MARK}>
          <Icon of={ICONS[step.key] ?? MapPin} size={17} />
        </span>
        <b class="tw:text-[.86rem] tw:font-semibold">{step.name}</b>
        <span class={WORDS}>{step.words}</span>
      </button>
    </li>
  );
}

interface GatesProps {
  title: string;
  /** What the picture shows, beside the title. */
  sub?: string;
  steps: GateStep[];
  /** Nim on its way through them; null leaves it room to come, undefined none. */
  walk?: Walk | null;
  /** Something about the gate picked, under what Nim says of it: a link to its calls. */
  more?: (step: GateStep) => ComponentChildren;
}

/** The gates as a panel. The telling one is explained until another is picked. */
export function Gates({ title, sub = "", steps, walk, more }: GatesProps) {
  const [picked, setPicked] = useState("");
  const telling = walk ? steps[stopIndex(steps)]?.key : tellingGate(steps);
  const shown = steps.find((step) => step.key === picked) ?? steps.find((step) => step.key === telling);
  const isWalked = walk !== undefined;
  const half = PERCENT / steps.length / 2;
  return (
    <section class={`${PANEL} aa-gates-panel`} aria-label={title}>
      <div class={PANEL_HEAD}>
        <h2>{title}</h2>
        <span>{sub}</span>
      </div>
      <div class={`tw:relative${isWalked ? " tw:mt-10" : ""}`}>
        <i class={LINK} style={{ left: `${half}%`, right: `${half}%` }} aria-hidden="true" />
        {walk ? <Walker walk={walk} /> : null}
        <ol class={ROW}>
          {steps.map((step) => (
            <Gate key={step.key} step={step} isPicked={step === shown} onPick={() => setPicked(step.key)} />
          ))}
        </ol>
      </div>
      {shown ? (
        <NimNote key={shown.key} mood={moodOfGate(shown)} title={shown.name}>
          <p class="tw:m-0">{shown.about}</p>
          {more?.(shown)}
        </NimNote>
      ) : null}
    </section>
  );
}

/** Nim's face beside a gate it explains: the weather there, or thinking when no call got that far. */
function moodOfGate(step: GateStep): Mood {
  if (step.state === "bad") return "flopped";
  if (step.state === "warn") return "worried";
  return step.state === "skip" ? "thinking" : "";
}
