/** What both connection maps draw with: a thing's picture, its card, and the panel that explains the one picked. */

import {
  Bot,
  Cloud,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  KeyRound,
  type LucideIcon,
  MessagesSquare,
  Scissors,
  Table2,
} from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { ConnectionFact, ConnectionNode, Opening } from "../../api/connections";
import { openingAddress } from "../../lib/connections";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { BUTTON } from "../overview/Parts";

const DRAWINGS: Record<string, LucideIcon> = {
  globe: Globe,
  scissors: Scissors,
  cpu: Cpu,
  table: Table2,
  database: Database,
  bot: Bot,
  cloud: Cloud,
  chat: MessagesSquare,
  key: KeyRound,
};
const PICTURE = "aa-cx-picture tw:flex-none tw:w-[26px] tw:h-[26px] tw:rounded-md";
/** The map beside the panel about what's picked, both closer together on a small laptop. */
export const MAP_AND_PANEL = [
  "aa-cx-columns tw:grid tw:grid-cols-[minmax(0,1fr)_330px] tw:gap-4.5 tw:items-start",
  "tw:max-[1380px]:grid-cols-[minmax(0,1fr)_284px] tw:max-[1380px]:gap-3",
].join(" ");

export const CARD = [
  "aa-cx-card tw:flex tw:gap-2.5 tw:items-start tw:w-full tw:min-w-0 tw:text-left tw:py-2.5 tw:px-2.5 tw:border",
  "tw:border-line-2 tw:rounded-[10px] tw:bg-paper tw:text-ink tw:font-sans tw:cursor-pointer",
  "tw:max-[1380px]:gap-[7px] tw:max-[1380px]:px-2 tw:max-[1380px]:[&_.aa-cx-picture]:w-5 tw:max-[1380px]:[&_.aa-cx-picture]:h-5",
  "tw:motion-safe:[transition:opacity_.18s,border-color_.18s,box-shadow_.18s] tw:hover:border-accent",
  "tw:aria-pressed:border-accent",
  "tw:aria-pressed:[box-shadow:0_0_0_2px_color-mix(in_srgb,var(--accent)_28%,transparent)]",
  "tw:focus-visible:[outline:2px_solid_var(--focus)] tw:focus-visible:[outline-offset:2px]",
].join(" ");
/** A card that is the head of a box around it: no border of its own. */
export const CARD_FLAT = "tw:[&&]:border-0 tw:[&&]:rounded-none tw:[&&]:bg-transparent";
export const DIM = "aa-dim tw:opacity-35";
const NOTE = "aa-cx-note tw:block tw:text-[.78rem] tw:leading-snug tw:text-muted";
export const TONE_TEXT: Record<string, string> = {
  bad: "tw:[&&]:text-bad tw:font-semibold",
  warn: "tw:[&&]:text-warn tw:font-semibold",
  ok: "tw:[&&]:text-ok",
};
const PANEL = [
  "aa-cx-panel tw:sticky tw:top-[calc(var(--bar)+12px)] tw:border tw:border-line tw:rounded-[14px] tw:bg-surface",
  "tw:py-4 tw:px-4.5 tw:min-w-0 tw:max-h-[calc(100vh-var(--bar)-24px)] tw:overflow-auto",
].join(" ");
const FACTS = [
  "aa-cx-facts tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:gap-x-3.5 tw:gap-y-1.5 tw:mt-3 tw:mb-0 tw:mx-0",
  "tw:text-[.84rem] tw:[&_dt]:text-muted tw:[&_dd]:m-0 tw:[&_dd]:text-right tw:[&_dd]:[overflow-wrap:anywhere]",
  "tw:[&_code]:[font:.78rem_var(--mono)]",
].join(" ");

/** A thing's picture: its AWS service's icon, else a line drawing. */
export function ThingPicture({ icon }: { icon: string }) {
  const drawing = DRAWINGS[icon];
  if (!drawing) return <img class={PICTURE} src={`static/icons/${icon}.svg`} alt="" />;
  return (
    <span class={`${PICTURE} tw:grid tw:place-items-center tw:bg-paper-2 tw:text-muted tw:[&_svg]:m-0`}>
      <Icon of={drawing} alone />
    </span>
  );
}

/** A thing's picture, name, what it is and what matters about it now. */
export function CardFace({ node, kind }: { node: ConnectionNode; kind?: string | undefined }) {
  return (
    <>
      <ThingPicture icon={node.icon} />
      <span class="tw:min-w-0">
        <b class="tw:block tw:text-[.88rem] tw:font-semibold tw:leading-snug tw:[overflow-wrap:anywhere]">
          {node.name}
        </b>
        <span class={NOTE}>{kind ?? node.kind}</span>
        {node.note ? <span class={`${NOTE} ${TONE_TEXT[node.tone] ?? ""}`}>{node.note}</span> : null}
      </span>
    </>
  );
}

function OpeningLink({ opening, kb, isFirst }: { opening: Opening; kb: string; isFirst: boolean }) {
  const isConsole = opening.kind === "console";
  const outside = isConsole ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <a
      class={isFirst ? `${BUTTON} aa-primary` : `${GHOST} tw:no-underline`}
      href={openingAddress(opening, kb)}
      {...outside}
    >
      {opening.label}
      {isConsole ? <Icon of={ExternalLink} /> : null}
    </a>
  );
}

function FactList({ facts }: { facts: ConnectionFact[] }) {
  if (!facts.length) return null;
  return (
    <dl class={FACTS}>
      {facts.map((fact) => (
        <>
          <dt key={`${fact.label}-name`}>{fact.label}</dt>
          <dd key={fact.label} class={TONE_TEXT[fact.tone] ?? ""}>
            {fact.code ? <code>{fact.value}</code> : fact.value}
          </dd>
        </>
      ))}
    </dl>
  );
}

/** What the thing picked is, what's in it, what it opens and what stops without it; `children` go after its facts. */
export function ThingPanel({ node, kb, children }: { node: ConnectionNode; kb: string; children?: ComponentChildren }) {
  return (
    <aside class={PANEL} aria-live="polite" aria-label="What it is">
      <header class="tw:flex tw:items-center tw:gap-2.5">
        <ThingPicture icon={node.icon} />
        <div class="tw:min-w-0">
          <h3 class="tw:m-0 tw:text-[1rem] tw:font-semibold tw:leading-snug tw:[overflow-wrap:anywhere]">
            {node.name}
          </h3>
          <span class="tw:text-muted tw:text-[.82rem]">{node.kind}</span>
        </div>
      </header>
      {node.note ? (
        <p class={`tw:mt-2.5 tw:mb-0 tw:text-[.86rem] ${TONE_TEXT[node.tone] ?? "tw:text-muted"}`}>{node.note}</p>
      ) : null}
      {node.says ? <p class="tw:mt-2.5 tw:mb-0 tw:text-[.89rem]">{node.says}</p> : null}
      <FactList facts={node.facts} />
      {children}
      {node.opens.length ? (
        <div class="aa-cx-opens tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mt-3.5">
          {node.opens.map((opening, index) => (
            <OpeningLink key={opening.label} opening={opening} kb={kb} isFirst={index === 0} />
          ))}
        </div>
      ) : null}
      {node.gone ? (
        <p class="aa-cx-gone tw:mt-3.5 tw:mb-0 tw:pt-3 tw:border-t tw:border-line tw:text-[.86rem] tw:text-muted">
          <b class="tw:font-semibold tw:text-ink">If it goes away:</b>
          {` ${node.gone}`}
        </p>
      ) : null}
    </aside>
  );
}
