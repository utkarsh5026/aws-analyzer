/**
 * The side: a rail of the services' icons (each name its tooltip; grey but for the open one and the one pointed at),
 * and beside it the open service's pages and commands
 * by group, each called by its plain title with the method name a notebook types beside it, each opening in a tab of
 * its own. The button at the rail's foot moves it to the page's other edge, its rail always outermost. Its fold button folds the commands away, leaving the rail, and opens them again, as does a click on a service's
 * icon in the folded rail, when it has commands to show. Bedrock's two services on the server are one here (lib/bedrock.ts). A service whose one page is all it has (Lambda's functions, Step Functions' state machines, Bedrock) shows the rail alone. The agent's ready-made checks aren't here: the Ask drawer beside a thing's page offers them.
 */

import { ChevronsLeft, ChevronsRight, PanelLeft, PanelRight } from "lucide-preact";
import type { Service } from "../api/types";
import { homeOf, ownServices } from "../lib/bedrock";
import { byGroup } from "../lib/find";
import { listedCommands } from "../lib/pages";
import { routeFor } from "../lib/route";
import { catalog, currentRoute, moveSide, openInNewTab, openSide, sideFolded, sidePlace, toggleSide } from "../state";
import { ServiceIcon } from "./bits";
import { GroupName } from "./GroupName";
import { Icon } from "./Icon";
import { SR } from "./look";
import { useGlide } from "./motion";
import { pagesOf, wholePageOf } from "./pages";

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
const SIDE_MOVE = [
  "aa-side-move tw:flex tw:flex-none tw:items-center tw:justify-center tw:w-10 tw:h-10 tw:mt-auto tw:p-0 tw:border-0",
  "tw:rounded-[9px] tw:bg-transparent tw:text-muted tw:cursor-pointer tw:hover:bg-paper-2 tw:hover:text-ink",
  "tw:[@media(max-width:820px)]:hidden",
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
  "tw:[@media(min-width:821px)]:[&.aa-on-right]:order-1 tw:[@media(min-width:821px)]:[&.aa-on-right]:flex-row-reverse",
  "tw:[@media(min-width:821px)]:[&.aa-on-right]:border-r-0 tw:[@media(min-width:821px)]:[&.aa-on-right]:border-l",
  "tw:[@media(min-width:821px)]:[&.aa-on-right]:border-l-line",
].join(" ");
const RAIL = [
  "aa-rail tw:flex tw:flex-none tw:flex-col tw:items-center tw:gap-1 tw:w-[var(--rail)] tw:pt-3 tw:px-0",
  "tw:pb-10 tw:overflow-y-auto tw:border-r tw:border-r-line tw:[.aa-side.aa-folded_&]:border-r-0",
  "tw:[@media(max-width:820px)]:flex-row tw:[@media(max-width:820px)]:flex-wrap",
  "tw:[@media(max-width:820px)]:w-auto tw:[@media(max-width:820px)]:py-2",
  "tw:[@media(max-width:820px)]:px-2.5 tw:[@media(max-width:820px)]:border-r-0",
  "tw:[@media(min-width:821px)]:[.aa-side.aa-on-right_&]:border-r-0",
  "tw:[@media(min-width:821px)]:[.aa-side.aa-on-right:not(.aa-folded)_&]:border-l",
  "tw:[@media(min-width:821px)]:[.aa-side.aa-on-right_&]:border-l-line",
].join(" ");
const SVC = [
  "aa-svc tw:[:where(&)]:[transition:background-color_.12s_ease,border-color_.12s_ease,color_.12s_ease]",
  "tw:motion-reduce:[:where(&):is(html_*)]:[transition:none] tw:flex tw:items-center tw:justify-center",
  "tw:w-10 tw:h-10 tw:rounded-[9px] tw:text-ink tw:no-underline tw:[&_img]:w-6 tw:[&_img]:h-6",
  "tw:[&:is(html_*)_img]:rounded-sm tw:[&_img]:flex-none tw:hover:bg-paper-2",
  "tw:[&:is(html_*).aa-on]:bg-surface tw:[&_img]:[transition:filter_.15s,opacity_.15s]",
  "tw:motion-reduce:[&_img]:[transition:none]",
  "tw:[&:not(.aa-on,:hover,:focus-visible)_img]:[filter:grayscale(1)] tw:[&:not(.aa-on,:hover,:focus-visible)_img]:opacity-65",
  "tw:[&.aa-on]:[box-shadow:var(--shadow),inset_0_0_0_1px_var(--line-2)] tw:relative",
  "tw:[&.aa-on::after]:absolute tw:[&.aa-on::after]:[content:''] tw:[&.aa-on::after]:-left-2",
  "tw:[&.aa-on::after]:top-2 tw:[&.aa-on::after]:bottom-2 tw:[&.aa-on::after]:w-[3px]",
  "tw:[&.aa-on::after]:rounded-full tw:[&.aa-on::after]:bg-accent",
  "tw:[@media(min-width:821px)]:[.aa-on-right_&.aa-on::after]:left-auto",
  "tw:[@media(min-width:821px)]:[.aa-on-right_&.aa-on::after]:-right-[7px]",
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

/** The fold button. Its arrows point the way the commands' panel goes: towards the page's edge to fold, away to open. */
function FoldButton({ folded }: { folded: boolean }) {
  const pointsRight = folded === (sidePlace.value === "left");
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
      <Icon of={pointsRight ? ChevronsRight : ChevronsLeft} alone size={14} />
    </button>
  );
}

/** Moves the side to the page's other edge: a picture of the page with its side there. */
function MoveButton() {
  const isLeft = sidePlace.value === "left";
  const label = `Move the sidebar to the ${isLeft ? "right" : "left"}`;
  return (
    <button type="button" class={SIDE_MOVE} onClick={moveSide} aria-label={label} title={label}>
      <Icon of={isLeft ? PanelRight : PanelLeft} alone size={18} />
    </button>
  );
}

export function Side() {
  const rail = useGlide<HTMLDivElement>();
  const route = currentRoute();
  const services = ownServices(catalog.value?.services ?? []);
  const current = homeOf(route.service);
  const hasMenu = !wholePageOf(current);
  const folded = sideFolded.value || !hasMenu;
  const open = services.find((service) => service.key === current);
  const place = sidePlace.value === "right" ? " aa-on-right" : "";
  return (
    <nav class={`${SIDE}${folded ? " aa-folded" : ""}${place}`} id="side" aria-label="Services">
      <div ref={rail} class={RAIL}>
        {folded && hasMenu ? <FoldButton folded /> : null}
        {services.map((service) => (
          <a
            key={service.key}
            class={`${SVC}${service.key === current ? " aa-on" : ""}`}
            href={`#/${service.key}`}
            title={service.title}
            onClick={sideFolded.value && !wholePageOf(service.key) ? openSide : undefined}
          >
            <ServiceIcon service={service} />
            <span class={SR}>{service.title}</span>
          </a>
        ))}
        <MoveButton />
      </div>
      {open && !folded ? (
        <div class={PANEL}>
          <div class={PANEL_HEAD}>
            <a href={`#/${open.key}`}>{open.title}</a>
            <FoldButton folded={false} />
          </div>
          <CommandList service={open} current={route.command} />
        </div>
      ) : null}
    </nav>
  );
}
