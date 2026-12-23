/** What the update card and the What's new page both draw: a line's parts, and the mark of what a change is about. */

import { Sparkles } from "lucide-preact";
import type { NewsPart } from "../../api/whatsNew";
import { AGENT_PAGE } from "../../lib/agent";
import { catalog } from "../../state";
import { AgentMark } from "../agent/parts";
import { ServiceIcon } from "../bits";
import { Icon } from "../Icon";

const MARK_SIZE = 22;
const TOOL_MARK = [
  "aa-news-tool tw:grid tw:place-items-center tw:w-[22px] tw:h-[22px] tw:rounded-[4px] tw:bg-accent-soft",
  "tw:text-accent-deep",
].join(" ");

function Words({ part }: { part: NewsPart }) {
  if (part.href) {
    return (
      <a href={part.href} target="_blank" rel="noreferrer">
        {part.text}
      </a>
    );
  }
  if (part.code) return <code>{part.text}</code>;
  if (part.italic) return <em>{part.text}</em>;
  if (part.bold) return <strong>{part.text}</strong>;
  return <>{part.text}</>;
}

/** A headline or a point, its code, stress and links drawn as such. */
export function Line({ parts }: { parts: NewsPart[] }) {
  return (
    <>
      {parts.map((part, place) => (
        <Words key={`${place}-${part.text}`} part={part} />
      ))}
    </>
  );
}

/** What a change is about: its service's icon, the agent's face, or a spark for the whole tool. */
export function ChangeMark({ about }: { about: string }) {
  if (about === AGENT_PAGE) return <AgentMark size={MARK_SIZE} />;
  const service = catalog.value?.services.find((each) => each.key === about);
  if (service) return <ServiceIcon service={service} />;
  return (
    <span class={TOOL_MARK}>
      <Icon of={Sparkles} alone size={14} />
    </span>
  );
}
