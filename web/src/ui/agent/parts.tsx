/**
 * Small pieces the Agent page's parts share: a service's badge (its AWS icon, or its letters on a tinted tile), a row
 * of them, and the agent's own mark, a spark in a softly lit disc.
 */

import { Sparkles } from "lucide-preact";
import { distinctServices, serviceLook } from "../../lib/agent";

const BADGE = [
  "aa-ag-badge tw:inline-grid tw:place-items-center tw:flex-none tw:rounded-[5px] tw:overflow-hidden",
  "tw:bg-paper-2 tw:text-muted tw:[font:600_.56rem/1_var(--mono)] tw:[letter-spacing:-.02em]",
  "tw:[&_img]:w-full tw:[&_img]:h-full",
].join(" ");

/** A service's badge: its architecture icon, else its first letters, its full name on hover. */
export function ServiceBadge({ code, size = 18 }: { code: string; size?: number }) {
  const look = serviceLook(code);
  return (
    <span class={BADGE} style={{ width: `${size}px`, height: `${size}px` }} title={look.title}>
      {look.icon ? <img src={`static/icons/${look.icon}.svg`} alt={look.title} /> : look.letters}
    </span>
  );
}

/** The services a call or a question reads, each once. */
export function ServiceBadges({ codes, size = 18 }: { codes: string[]; size?: number }) {
  const shown = distinctServices(codes);
  if (!shown.length) return null;
  return (
    <span class="aa-ag-badges tw:inline-flex tw:items-center tw:gap-1 tw:flex-none">
      {shown.map((code) => (
        <ServiceBadge key={code} code={code} size={size} />
      ))}
    </span>
  );
}

const MARK = [
  "aa-ag-mark tw:relative tw:inline-grid tw:place-items-center tw:flex-none tw:rounded-full tw:text-accent",
  "tw:bg-accent-soft tw:[box-shadow:inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_28%,transparent)]",
  "tw:[&.aa-busy]:[animation:aa-ag-breathe_2.4s_ease-in-out_infinite] tw:motion-reduce:[&.aa-busy]:[animation:none]",
].join(" ");

/** The agent's mark: a spark in a lit disc, breathing while it works. */
export function AgentMark({ size = 30, busy = false }: { size?: number; busy?: boolean }) {
  return (
    <span class={`${MARK}${busy ? " aa-busy" : ""}`} style={{ width: `${size}px`, height: `${size}px` }}>
      <Sparkles size={Math.round(size * 0.52)} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}
