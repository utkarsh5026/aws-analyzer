/**
 * A service's page: what needs attention in it (checked when the page opens, only this service read), what's live in
 * it (Lambda: what's running now), then its commands by group, each a card that opens its form.
 */

import type { ComponentType } from "preact";
import type { Service } from "../api/types";
import { byGroup } from "../lib/find";
import { listedCommands } from "../lib/pages";
import { routeFor } from "../lib/route";
import { NeedsAttention, useAttention } from "./Attention";
import { Crumbs } from "./bits";
import { GroupName } from "./GroupName";
import { LiveActivity } from "./LiveActivity";
import { HEAD } from "./look";
import { pagesOf } from "./pages";
import { Scene } from "./scenes/Scene";

const LEDE = [
  "aa-lede tw:max-w-[46rem] tw:mt-0 tw:mx-0 tw:mb-4.5 tw:text-muted tw:[.aa-about_&]:m-0",
  "tw:[.aa-about_&]:text-[.9rem] tw:[.aa-about.aa-clamped_&]:flex-1 tw:[.aa-about.aa-clamped_&]:min-w-0",
  "tw:[.aa-about.aa-clamped_&]:overflow-hidden tw:[.aa-about.aa-clamped_&]:text-ellipsis",
  "tw:[.aa-about.aa-clamped_&]:whitespace-nowrap",
].join(" ");
const CARDS = [
  "aa-cards tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:grid tw:grid-cols-[repeat(auto-fill,minmax(250px,1fr))] tw:gap-3",
].join(" ");
const CARD = [
  "aa-card",
  "tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:block tw:py-3.5 tw:px-4 tw:border",
  "tw:border-line tw:rounded-[10px] tw:bg-surface tw:text-ink tw:no-underline",
  "tw:[box-shadow:var(--shadow)] tw:hover:border-accent tw:[&_code]:text-accent-deep",
  "tw:[&_code]:font-semibold tw:[&_p]:mt-1 tw:[&_p]:mx-0 tw:[&_p]:mb-0 tw:[&_p]:text-muted",
  "tw:[&_p]:text-[.86rem] tw:[&_p]:leading-[1.5] tw:[&_img]:w-9 tw:[&_img]:h-9 tw:[&_img]:rounded-md",
  "tw:[&_img]:[float:right] tw:[&_img]:ml-2.5",
].join(" ");
const GROUP = [
  "aa-group tw:mt-6.5 tw:mx-0 tw:mb-2 tw:text-muted tw:text-[.75rem] tw:font-semibold",
  "tw:[letter-spacing:.06em] tw:uppercase tw:[.aa-live-head_&]:m-0 tw:[.aa-live-head_&]:flex",
  "tw:[.aa-live-head_&]:items-center tw:[.aa-live-head_&]:gap-2",
].join(" ");

const LIVE_PANELS: Record<string, ComponentType> = { lambda_functions: LiveActivity };

/** What the page's lede says of its commands: how many, or, when its own pages do them all, that it only reads. */
function commandsLede(count: number, viewName: string): string {
  if (!count) return "Everything here only reads.";
  return `${count} ${count === 1 ? "command" : "commands"} from ${viewName} in a notebook. Each one only reads.`;
}

/** Whether the service was checked and nothing in it needs doing: its character can nap. */
function isAllClear({ attention, checking }: ReturnType<typeof useAttention>): boolean {
  return Boolean(attention && !checking && !attention.note && !attention.concerns.length);
}

export function ServicePage({ service }: { service: Service }) {
  const viewName = service.title === "S3" ? "S3View" : "its View";
  const check = useAttention(service);
  const Live = LIVE_PANELS[service.key];
  return (
    <>
      <div class={`${HEAD} tw:flex tw:items-center tw:justify-between tw:gap-8 tw:mb-4 tw:max-w-[60rem]`}>
        <div>
          <Crumbs service={service} />
          <h1>{service.title}</h1>
          <p class={LEDE}>{commandsLede(listedCommands(service).length, viewName)}</p>
        </div>
        <Scene service={service.key} isWorking={check.checking} mood={isAllClear(check) ? "napping" : ""} />
      </div>
      {pagesOf(service.key).length ? (
        <div class={`${CARDS} aa-page-cards tw:mt-0 tw:mx-0 tw:mb-5.5`}>
          {pagesOf(service.key).map((page) => (
            <a
              key={page.name}
              class={`${CARD} aa-page-card tw:[&]:border-l-3 tw:[&]:border-l-accent tw:[&_strong]:text-accent-deep`}
              href={`#/${service.key}/${page.name}`}
            >
              <strong>{page.title}</strong>
              <p>{page.about}</p>
            </a>
          ))}
        </div>
      ) : null}
      <NeedsAttention service={service} check={check} />
      {Live ? <Live /> : null}
      {[...byGroup(listedCommands(service))].map(([group, commands]) => [
        <h2 key={`${group}-title`} class={GROUP}>
          <GroupName group={group} />
        </h2>,
        <div key={group} class={CARDS}>
          {commands.map((command) => (
            <a key={command.name} class={CARD} href={routeFor(service.key, command.name)}>
              <code>{`${command.name}()`}</code>
              <p>{command.about}</p>
            </a>
          ))}
        </div>,
      ])}
    </>
  );
}
