/**
 * Small pieces the Agent page's parts share: a service's badge (its AWS icon, or its letters on a tinted tile), a row
 * of them, and the agent's own mark: its icon on a tinted tile.
 */

import { distinctServices, serviceLook } from "../../lib/agent";
import { AgentIcon } from "../AgentIcon";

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
  "aa-ag-mark tw:inline-grid tw:place-items-center tw:flex-none tw:rounded-[7px] tw:text-accent",
  "tw:bg-accent-soft",
].join(" ");

/** The agent's mark: its icon on a tinted tile. */
export function AgentMark({ size = 26 }: { size?: number }) {
  return (
    <span class={MARK} style={{ width: `${size}px`, height: `${size}px` }}>
      <AgentIcon size={Math.round(size * 0.6)} strokeWidth={2} aria-hidden="true" />
    </span>
  );
}

/** A note in the conversation: a question that couldn't be asked, a lost connection. */
export const NOTE = "tw:m-0 tw:py-2.5 tw:px-3.5 tw:rounded-lg tw:bg-warn-soft tw:text-[.9rem]";
