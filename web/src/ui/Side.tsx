/**
 * The side: a rail of the services' icons (each name its tooltip), and beside it the open service's pages and commands
 * by group, each called by its plain title with the method name a notebook types beside it, each opening in a tab of
 * its own. Its button folds the commands away, leaving the rail, and opens them again, as does a click on a service's
 * icon in the folded rail. Above them, "Ask the agent": the agent's ready-made commands for the service (/health,
 * /why-failing ...), each opening the agent's tab and running there, on the thing the page is about when it's a
 * function's, bucket's or knowledge base's page.
 */

import { useEffect } from "preact/hooks";
import type { AgentCommandInfo } from "../api/agent";
import type { Service } from "../api/types";
import { commandRoute, commandsFor, commandUsage, pageTarget } from "../lib/agentCommands";
import { byGroup } from "../lib/find";
import { listedCommands } from "../lib/pages";
import { routeFor } from "../lib/route";
import {
  agentCommands,
  catalog,
  currentRoute,
  loadAgentCommands,
  openAgent,
  openInNewTab,
  openSide,
  sideFolded,
  toggleSide,
} from "../state";
import { AgentIcon } from "./AgentIcon";
import { ServiceIcon } from "./bits";
import { GroupName } from "./GroupName";
import { SR } from "./look";
import { pagesOf } from "./pages";

const CMD = [
  "aa-cmd tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:flex tw:items-baseline tw:gap-2 tw:py-1",
  "tw:px-2 tw:rounded-md tw:text-ink tw:no-underline tw:text-[.86rem] tw:leading-[1.45]",
  "tw:[&_code]:[flex:0_1_auto] tw:[&_code]:max-w-[48%] tw:[&_code]:overflow-hidden",
  "tw:[&_code]:text-muted tw:[&_code]:[font:.72rem_var(--mono)] tw:[&_code]:text-ellipsis",
  "tw:[&_code]:whitespace-nowrap tw:hover:bg-paper-2 tw:[&:is(html_*).aa-on]:bg-accent-soft",
  "tw:[&.aa-on]:text-accent-deep tw:[&.aa-on]:font-medium tw:[&.aa-on_code]:text-accent",
  "tw:[&:is(html_*).aa-page-link]:font-semibold",
].join(" ");
const CMD_TITLE = "aa-cmd-title tw:flex-1 tw:min-w-0";
const CMDS = [
  "aa-cmds tw:flex tw:flex-col tw:gap-[1px] tw:[&_h4]:mt-3.5 tw:[&_h4]:mr-0 tw:[&_h4]:mb-[3px]",
  "tw:[&_h4]:ml-2 tw:[&_h4]:text-muted tw:[&_h4]:text-[.7rem] tw:[&_h4]:font-semibold",
  "tw:[&_h4]:[letter-spacing:.06em] tw:[&_h4]:uppercase",
].join(" ");
const CMDS_LABEL = [
  "aa-cmds-label tw:mr-0 tw:mb-[3px] tw:ml-2 tw:text-muted tw:text-[.7rem] tw:font-semibold",
  "tw:[letter-spacing:.06em] tw:uppercase tw:mt-0.5",
].join(" ");
const SIDE_FOLD = [
  "aa-side-fold tw:flex-none tw:py-[1px] tw:px-2 tw:border tw:border-line-2 tw:rounded-[7px]",
  "tw:bg-surface tw:text-muted tw:text-[.85rem] tw:cursor-pointer tw:hover:text-ink",
  "tw:[.aa-rail_&]:mb-1.5 tw:[@media(max-width:820px)]:[.aa-rail_&:is(html_*)]:mt-0",
  "tw:[@media(max-width:820px)]:[.aa-rail_&:is(html_*)]:mr-1.5",
  "tw:[@media(max-width:820px)]:[.aa-rail_&:is(html_*)]:mb-0",
  "tw:[@media(max-width:820px)]:[.aa-rail_&:is(html_*)]:ml-0",
].join(" ");
const SIDE = [
  "aa-side tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline-offset:2px]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:rounded-md",
  "tw:[:where(&)_code]:[font-feature-settings:'calt'_0,'liga'_0]",
  "tw:[:where(&)_:is(code,kbd,pre)]:font-mono tw:[:where(&)_:is(code,kbd,pre)]:text-[.9em]",
  "tw:[:where(&):is(html_*)_button]:[font:inherit] tw:[:where(&)_button]:text-inherit",
  "tw:[:where(&)_a]:text-accent tw:sticky tw:top-[var(--bar)] tw:flex tw:h-[calc(100vh_-_var(--bar))] tw:border-r",
  "tw:border-r-line tw:bg-paper tw:[@media(max-width:820px)]:static",
  "tw:[@media(max-width:820px)]:flex-col tw:[@media(max-width:820px)]:h-auto",
  "tw:[@media(max-width:820px)]:border-r-0 tw:[@media(max-width:820px)]:border-b",
  "tw:[@media(max-width:820px)]:border-b-line",
].join(" ");
const RAIL = [
  "aa-rail tw:flex tw:flex-none tw:flex-col tw:items-center tw:gap-1 tw:w-[var(--rail)] tw:pt-3 tw:px-0",
  "tw:pb-10 tw:overflow-y-auto tw:border-r tw:border-r-line tw:[.aa-side.aa-folded_&]:border-r-0",
  "tw:[@media(max-width:820px)]:flex-row tw:[@media(max-width:820px)]:flex-wrap",
  "tw:[@media(max-width:820px)]:w-auto tw:[@media(max-width:820px)]:py-2",
  "tw:[@media(max-width:820px)]:px-2.5 tw:[@media(max-width:820px)]:border-r-0",
].join(" ");
const SVC = [
  "aa-svc tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:flex tw:items-center tw:justify-center",
  "tw:w-10 tw:h-10 tw:rounded-[9px] tw:text-ink tw:no-underline tw:[&_img]:w-6 tw:[&_img]:h-6",
  "tw:[&:is(html_*)_img]:rounded-sm tw:[&_img]:flex-none tw:hover:bg-paper-2",
  "tw:[&:is(html_*).aa-on]:bg-surface",
  "tw:[&.aa-on]:[box-shadow:var(--shadow),inset_0_0_0_1px_var(--line-2)]",
].join(" ");
const PANEL = [
  "aa-panel tw:flex-1 tw:min-w-0 tw:pt-3 tw:px-2.5 tw:pb-10 tw:overflow-y-auto",
  "tw:[@media(max-width:820px)]:max-h-[45vh] tw:[@media(max-width:820px)]:border-t",
  "tw:[@media(max-width:820px)]:border-t-line",
].join(" ");
const PANEL_HEAD = [
  "aa-panel-head tw:flex tw:items-center tw:gap-2 tw:pt-0.5 tw:pr-1 tw:pb-2 tw:pl-2 tw:[&_a]:flex-1",
  "tw:[&_a]:min-w-0 tw:[&_a]:text-ink tw:[&_a]:font-semibold tw:[&_a]:no-underline",
].join(" ");

/**
 * A plain click on a command opens it in a tab of its own, as a code editor opens a file: the tab that shows it
 * already, else a new one beside its service's other tabs. Ctrl, Shift or a middle click keep the browser's own way.
 */
function openAsTab(event: MouseEvent) {
  const isPlainClick = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  if (!isPlainClick || !(event.currentTarget instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  openInNewTab(event.currentTarget.getAttribute("href") ?? "#/");
}

function CommandLink({
  service,
  name,
  title,
  about,
  current,
}: {
  service: Service;
  name: string;
  title: string;
  about: string;
  current: string;
}) {
  return (
    <a
      class={`${CMD}${name === current ? " aa-on" : ""}`}
      href={routeFor(service.key, name)}
      title={about}
      onClick={openAsTab}
    >
      <span class={CMD_TITLE}>{title}</span>
      {title === name ? null : <code>{name}</code>}
    </a>
  );
}

const AGENT_LABEL = `${CMDS_LABEL} tw:flex tw:items-center tw:gap-1.5 tw:text-accent`;
const AGENT_FOR = "aa-agent-for tw:mt-0 tw:mr-0 tw:mb-1 tw:ml-2 tw:text-muted tw:text-[.74rem] tw:leading-[1.4]";
const AGENT_CMD = `aa-agent-cmd ${CMD.replace(/^aa-cmd /, "")} tw:[&_code]:text-accent`;
const AGENT_CMDS = `aa-agent-cmds ${CMDS.replace(/^aa-cmds /, "")} tw:mb-3 tw:pb-3 tw:border-b tw:border-line`;

/** A plain click runs the command in the agent's tab (the open one, else a new one); Ctrl or Shift keep the browser's. */
function openInAgent(event: MouseEvent) {
  const isPlainClick = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  if (!isPlainClick || !(event.currentTarget instanceof HTMLAnchorElement)) return;
  event.preventDefault();
  openAgent(event.currentTarget.getAttribute("href") ?? "#/agent");
}

function AgentCommandLink({
  command,
  service,
  target,
}: {
  command: AgentCommandInfo;
  service: string;
  target: string;
}) {
  const usage = commandUsage(command, service);
  const about = target && command.target ? `${command.about} On ${target}.` : command.about;
  return (
    <a
      class={AGENT_CMD}
      href={commandRoute(command, service, target)}
      title={`${about}\n${usage}`}
      onClick={openInAgent}
    >
      <span class={CMD_TITLE}>{command.title}</span>
      <code>/{command.name}</code>
    </a>
  );
}

/** The agent's commands for the open service, on the page's thing when it has one; nothing when it has none. */
function AgentCommandList({ service }: { service: Service }) {
  useEffect(loadAgentCommands, []);
  const commands = commandsFor(agentCommands.value?.commands ?? [], service.key);
  if (!commands.length) return null;
  const target = pageTarget(currentRoute());
  return (
    <div class={AGENT_CMDS}>
      <p class={AGENT_LABEL}>
        <AgentIcon size={13} strokeWidth={2} aria-hidden="true" /> Ask the agent
      </p>
      <p class={AGENT_FOR}>
        {target ? (
          <>
            About <code>{target}</code>, read-only
          </>
        ) : (
          "Read-only, worst first"
        )}
      </p>
      {commands.map((command) => (
        <AgentCommandLink key={command.name} command={command} service={service.key} target={target} />
      ))}
    </div>
  );
}

function CommandList({ service, current }: { service: Service; current: string }) {
  const pages = pagesOf(service.key);
  return (
    <div class={CMDS}>
      {pages.length ? <p class={CMDS_LABEL}>Pages</p> : null}
      {pages.map((page) => (
        <a
          key={page.name}
          class={`${CMD} aa-page-link${page.name === current ? " aa-on" : ""}`}
          href={`#/${service.key}/${page.name}`}
          title={page.about}
          onClick={openAsTab}
        >
          <span class={CMD_TITLE}>{page.title}</span>
        </a>
      ))}
      {[...byGroup(listedCommands(service))].map(([group, commands]) => [
        <h4 key={group}>
          <GroupName group={group} />
        </h4>,
        ...commands.map((command) => (
          <CommandLink
            key={command.name}
            service={service}
            name={command.name}
            title={command.title || command.name}
            about={command.about}
            current={current}
          />
        )),
      ])}
    </div>
  );
}

function FoldButton({ folded }: { folded: boolean }) {
  return (
    <button
      type="button"
      class={SIDE_FOLD}
      onClick={toggleSide}
      aria-expanded={!folded}
      aria-controls="side"
      aria-label={folded ? "Show the commands" : "Hide the commands"}
      title={folded ? "Show the commands" : "Hide the commands"}
    >
      <span aria-hidden="true">{folded ? "»" : "«"}</span>
    </button>
  );
}

export function Side() {
  const route = currentRoute();
  const services = catalog.value?.services ?? [];
  const folded = sideFolded.value;
  const open = services.find((service) => service.key === route.service);
  return (
    <nav class={`${SIDE}${folded ? " aa-folded" : ""}`} id="side" aria-label="Services">
      <div class={RAIL}>
        {folded ? <FoldButton folded /> : null}
        {services.map((service) => (
          <a
            key={service.key}
            class={`${SVC}${service.key === route.service ? " aa-on" : ""}`}
            href={`#/${service.key}`}
            title={service.title}
            onClick={folded ? openSide : undefined}
          >
            <ServiceIcon service={service} />
            <span class={SR}>{service.title}</span>
          </a>
        ))}
      </div>
      {open && !folded ? (
        <div class={PANEL}>
          <div class={PANEL_HEAD}>
            <a href={`#/${open.key}`}>{open.title}</a>
            <FoldButton folded={false} />
          </div>
          <AgentCommandList service={open} />
          <CommandList service={open} current={route.command} />
        </div>
      ) : null}
    </nav>
  );
}
