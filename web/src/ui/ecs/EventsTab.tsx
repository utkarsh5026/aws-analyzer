/** The Events tab: each deployment and how it went, then what ECS wrote about the service, newest first. */

import type { EcsPage } from "../../api/ecs";
import { changedAgo } from "../../lib/ago";
import { momentWords } from "../../lib/ecs";
import { FL_STATUS, FL_STATUS_DOT, FL_TABLE } from "../listLook";
import { OV_H, QUIET } from "../look";
import { DeploymentLine } from "./DeploymentLine";

const LINE = [
  "tw:grid tw:grid-cols-[9em_9em_minmax(0,1fr)] tw:items-baseline tw:gap-4 tw:py-2.5 tw:px-4.5 tw:text-[.88rem]",
  "tw:border-t tw:border-line tw:first:border-t-0",
].join(" ");

function Pill({ tone, words }: { tone: string; words: string }) {
  return (
    <span class={`${FL_STATUS} aa-tone-${tone || "idle"} tw:justify-self-start`}>
      <span class={FL_STATUS_DOT} aria-hidden="true" />
      {words}
    </span>
  );
}

export function EventsTab({ page }: { page: EcsPage }) {
  return (
    <>
      <section aria-label="Deployments">
        <h2 class={OV_H}>Deployments</h2>
        <ul class={`${FL_TABLE} tw:m-0 tw:p-0 tw:list-none`}>
          {page.deployments.map((deployment) => (
            <li key={deployment.id} class={LINE}>
              <span class="tw:text-muted tw:text-[.8rem]">
                {deployment.created ? momentWords(deployment.created) : ""}
              </span>
              <Pill tone={deployment.tone} words={deployment.status} />
              <div class="tw:min-w-0">
                <code class="tw:text-[.84rem]">{deployment.definition}</code>
                <DeploymentLine deployment={deployment} ago={changedAgo(deployment.created)} />
                {deployment.reason ? <p class="tw:mt-1 tw:mb-0 tw:text-[.84rem]">{deployment.reason}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Events">
        <h2 class={OV_H}>What ECS says</h2>
        {page.events.length ? (
          <ol class={`${FL_TABLE} aa-ecs-events tw:m-0 tw:p-0 tw:list-none`}>
            {page.events.map((event, index) => (
              <li key={index} class={LINE}>
                <time class="tw:text-muted tw:text-[.8rem]" dateTime={event.time}>
                  {momentWords(event.time)}
                </time>
                <Pill tone={event.tone} words={`${event.kind[0]?.toUpperCase() ?? ""}${event.kind.slice(1)}`} />
                <span class="tw:wrap-anywhere">{event.says}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p class={QUIET}>ECS has written nothing about it.</p>
        )}
        <p class={QUIET}>ECS keeps a service's last 100 messages.</p>
      </section>
    </>
  );
}
