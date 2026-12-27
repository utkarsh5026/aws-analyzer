/**
 * One thing a state calls, the same wherever the page names it (the Overview's side column, a state's panel, a step of
 * an execution): its service's badge and its name, a link to its page here or on the AWS console, or for one chosen at
 * run time the expression that picks it, with its service's page.
 */

import { ExternalLink } from "lucide-preact";
import type { Callee } from "../../api/stepfunctions";
import { calleeLink, serviceLink } from "../../lib/callees";
import type { DayWindow } from "../../lib/dayWindow";
import { ServiceBadge } from "../agent/parts";
import { Icon } from "../Icon";

const LINE = "aa-sfn-callee tw:inline-flex tw:items-center tw:gap-1.5 tw:min-w-0 tw:max-w-full tw:flex-wrap";
const NAME = "tw:font-mono tw:text-[.78rem] tw:[overflow-wrap:anywhere]";
const NOTE = "tw:text-[.76rem] tw:text-muted";

function Named({ callee, days }: { callee: Callee; days: DayWindow }) {
  const link = calleeLink(callee, days);
  if (!link) return <code class={NAME}>{callee.name}</code>;
  if (!link.isConsole) {
    return (
      <a href={link.href} class={NAME}>
        {callee.name}
      </a>
    );
  }
  return (
    <a
      href={link.href}
      class={`${NAME} tw:inline-flex tw:items-center tw:gap-1`}
      target="_blank"
      rel="noreferrer noopener"
      title={`${callee.name} in the AWS console`}
    >
      {callee.name}
      <Icon of={ExternalLink} size={12} />
    </a>
  );
}

function Unnamed({ callee }: { callee: Callee }) {
  const service = serviceLink(callee);
  return (
    <>
      <span class={NOTE}>
        {callee.chosen_by ? (
          <>
            {"chosen at run time from "}
            <code class={NAME}>{callee.chosen_by}</code>
          </>
        ) : (
          callee.title
        )}
      </span>
      {service ? (
        <a href={service.href} class="tw:text-[.78rem]">
          {`Open ${service.title}`}
        </a>
      ) : null}
    </>
  );
}

/** A callee by its badge and name. */
export function CalleeName({ callee, days }: { callee: Callee; days: DayWindow }) {
  return (
    <span class={LINE}>
      <ServiceBadge code={callee.service} size={16} />
      {callee.name ? <Named callee={callee} days={days} /> : <Unnamed callee={callee} />}
      {callee.elsewhere ? <span class={NOTE}>{`in ${callee.elsewhere}`}</span> : null}
    </span>
  );
}
