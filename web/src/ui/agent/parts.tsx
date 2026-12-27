/**
 * Small pieces the Agent page's parts share: a service's badge (its AWS architecture icon; else its line drawing on
 * its AWS category's colour, as the notebook's chat window badges CloudWatch and its Logs; else its letters on a grey
 * tile), a row of them, and the agent's own mark: Nim.
 */

import {
  ChartLine,
  Cpu,
  Hammer,
  KeyRound,
  Layers,
  LockKeyhole,
  type LucideIcon,
  Network,
  Package,
  Plug,
  ScrollText,
} from "lucide-preact";
import { distinctServices, type ServiceDrawing, serviceLook } from "../../lib/agent";
import type { Mood } from "../../lib/nim";
import { mascotShown } from "../../state";
import { MoodIcon } from "../nim/MoodIcon";
import { Nim } from "../nim/Nim";

const BADGE = [
  "aa-ag-badge tw:inline-grid tw:place-items-center tw:flex-none tw:rounded-[4px] tw:overflow-hidden",
  "tw:bg-paper-2 tw:text-muted tw:[font:600_.56rem/1_var(--mono)] tw:[letter-spacing:-.02em]",
  "tw:[&_img]:w-full tw:[&_img]:h-full tw:[&.aa-drawn]:[color:#fff]",
].join(" ");

const DRAWINGS: Record<Exclude<ServiceDrawing, "">, LucideIcon> = {
  logs: ScrollText,
  chart: ChartLine,
  key: KeyRound,
  chip: Cpu,
  network: Network,
  plug: Plug,
  lock: LockKeyhole,
  box: Package,
  stack: Layers,
  build: Hammer,
};

/** A service's badge, its full name on hover. */
export function ServiceBadge({ code, size = 18 }: { code: string; size?: number }) {
  const look = serviceLook(code);
  const box = { width: `${size}px`, height: `${size}px` };
  if (look.icon) {
    return (
      <span class={BADGE} style={box} title={look.title}>
        <img src={`static/icons/${look.icon}.svg`} alt={look.title} />
      </span>
    );
  }
  if (look.drawing) {
    const Drawing = DRAWINGS[look.drawing];
    return (
      <span class={`${BADGE} aa-drawn`} style={{ ...box, background: look.colour }} title={look.title}>
        <Drawing size={Math.round(size * 0.68)} strokeWidth={2.2} aria-label={look.title} />
      </span>
    );
  }
  return (
    <span class={BADGE} style={box} title={look.title}>
      {look.letters}
    </span>
  );
}

/** The services a call or a question reads, each once. */
export function ServiceBadges({ codes, size = 18 }: { codes: string[]; size?: number }) {
  const shown = distinctServices(codes);
  if (!shown.length) return null;
  return (
    <span class="aa-ag-badges tw:inline-flex tw:items-center tw:gap-[3px] tw:flex-none">
      {shown.map((code) => (
        <ServiceBadge key={code} code={code} size={size} />
      ))}
    </span>
  );
}

/** The agent's mark: Nim, whose face says how the question beside it is going, or a plain icon with the mascot off. */
export function AgentMark({ size = 26, mood = "" }: { size?: number; mood?: Mood }) {
  return (
    <span class="aa-ag-mark tw:inline-grid tw:place-items-center tw:flex-none">
      {mascotShown.value ? (
        <Nim mood={mood} size={size} isSmall />
      ) : (
        <MoodIcon mood={mood} size={size} isBare isAgent />
      )}
    </span>
  );
}

/** A note in the conversation: a question that couldn't be asked, a lost connection. */
export const NOTE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-lg tw:bg-warn-soft tw:text-[.9rem]";

/** How answers read in a narrow column (the Ask drawer, the conversation beside an artifact), on the box around them. */
export const NARROW_ANSWERS = [
  "tw:[&_.aa-ag-question]:text-[.94rem] tw:[&_.aa-ag-answer_.aa-md]:text-[.95rem]",
  "tw:[&_.aa-ag-reply]:grid-cols-[minmax(0,1fr)] tw:[&_.aa-ag-reply>.aa-ag-mark]:hidden",
  "tw:[&_.aa-ag-asked]:max-w-[92%] tw:[&_.aa-ag-fixes_ol]:px-3",
  "tw:[&_.aa-ag-detail]:grid-cols-[minmax(0,1fr)]",
  "tw:[&_.aa-ag-detail_dt]:-mb-1.5 tw:[&_.aa-ag-detail_dt]:text-[.74rem]",
  "tw:[&_.aa-ag-answer_.aa-md]:leading-[1.62] tw:[&_.aa-ag-finding]:grid-cols-[22px_minmax(0,1fr)]",
  "tw:[&_.aa-ag-finding_.aa-ag-open]:col-start-2 tw:[&_.aa-ag-finding_.aa-ag-open]:row-start-2",
  "tw:[&_.aa-ag-finding>div]:col-start-2 tw:[&_.aa-ag-finding>div]:col-end-3",
].join(" ");
