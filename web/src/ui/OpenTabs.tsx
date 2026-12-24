/**
 * Two buttons in the bar for the tabs as a whole: Tabs, which opens every open tab listed by service (each with its
 * status and a close button, each service with Close all, then Close finished and Close all tabs), and, while results
 * wait to be looked at, "2 ready", which goes to the first of them.
 */

import { BellDot, ChevronDown, Layers, X } from "lucide-preact";
import { closeService, closeTab, closeWhere, serviceOf, tabGroups } from "../lib/tabs";
import { catalog, changeTabs, switchToTab, tabs, tabsLeftOut } from "../state";
import { unseen } from "../tabActivity";
import { Icon } from "./Icon";
import { GHOST } from "./look";
import { groupLabel, isPlainClick, statusOf, TabDot, TabMark, tabFace } from "./TabStrip";
import { useDetailsMenu } from "./useDetailsMenu";

const OTAB = "aa-otab tw:flex tw:items-center tw:rounded-[7px] tw:hover:bg-paper-2 tw:[&.aa-on]:bg-paper-2";
const OTAB_LINK = [
  "aa-otab-link tw:flex tw:flex-1 tw:items-center tw:gap-2 tw:min-w-0 tw:py-[5px] tw:px-2 tw:text-ink",
  "tw:no-underline tw:text-[.84rem] tw:[&_span:not(.aa-spin,.aa-tab-dot,.aa-tab-halo)]:overflow-hidden",
  "tw:[&_span:not(.aa-spin,.aa-tab-dot,.aa-tab-halo)]:text-ellipsis",
  "tw:[&_span:not(.aa-spin,.aa-tab-dot,.aa-tab-halo)]:whitespace-nowrap",
].join(" ");
const OTAB_CLOSE = [
  "aa-otab-close tw:grid tw:[place-items:center] tw:w-5.5 tw:h-5.5 tw:mr-1 tw:p-0 tw:border-0",
  "tw:rounded-[5px] tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:bg-line",
  "tw:hover:text-ink",
].join(" ");
const OPENTABS = [
  "aa-opentabs tw:relative tw:flex-none tw:self-end tw:mb-[3px] tw:[&_summary]:flex tw:[&_summary]:items-center",
  "tw:[&_summary]:gap-1.5 tw:[&_summary]:h-7 tw:[&_summary]:px-2.5 tw:[&:is(html_*)_summary]:rounded-md",
  "tw:[&_summary]:text-muted tw:[&_summary:hover]:bg-paper-2 tw:[&_summary:hover]:text-ink",
  "tw:[&[open]_summary]:bg-paper-2 tw:[&[open]_summary]:text-ink",
  "tw:[&_summary]:text-[.8rem] tw:[&_summary]:cursor-pointer tw:[&_summary]:list-none",
  "tw:[&_summary]:whitespace-nowrap tw:[&_summary::-webkit-details-marker]:hidden",
].join(" ");
const JOBS_LIST = [
  "aa-jobs-list tw:absolute tw:right-0 tw:top-[calc(100%_+_6px)] tw:z-30 tw:[&]:w-[min(520px,90vw)]",
  "tw:m-0 tw:p-1.5 tw:list-none tw:border tw:border-line tw:rounded-[10px] tw:bg-surface",
  "tw:[box-shadow:0_8px_24px_rgba(43,38,34,.12)]",
].join(" ");
const OTABS = [
  "aa-otabs tw:w-[min(380px,90vw)] tw:max-h-[min(70vh,560px)] tw:overflow-y-auto",
  "tw:[&_section_+_section]:border-t tw:[&_section_+_section]:border-t-line",
  "tw:[&_section_+_section]:mt-1 tw:[&_section_+_section]:pt-1 tw:[&_ul]:m-0 tw:[&_ul]:p-0",
  "tw:[&_ul]:list-none",
].join(" ");
const OTABS_HEAD = [
  "aa-otabs-head tw:flex tw:items-center tw:gap-2 tw:my-1 tw:mx-1.5 tw:text-[.82rem] tw:font-semibold",
  "tw:[&_span]:flex-1",
].join(" ");
const OTABS_FOOT = [
  "aa-otabs-foot tw:flex tw:flex-wrap tw:gap-1.5 tw:mt-1.5 tw:pt-2 tw:px-1.5 tw:pb-0.5 tw:border-t",
  "tw:border-t-line tw:[&_.aa-bad]:text-bad",
].join(" ");
const READY = [
  "aa-ready tw:flex tw:flex-none tw:items-center tw:gap-2 tw:h-8 tw:px-3 tw:border tw:border-accent",
  "tw:rounded-lg tw:bg-accent-soft tw:text-ink tw:text-[.82rem] tw:no-underline tw:whitespace-nowrap",
  "tw:[&.aa-bad]:border-bad tw:[&.aa-bad]:bg-bad-soft",
].join(" ");

function TabLine({ index }: { index: number }) {
  const target = tabs.value.hashes[index] ?? "";
  const face = tabFace(target, catalog.value);
  const status = statusOf(target);
  return (
    <li class={`${OTAB}${index === tabs.value.active ? " aa-on" : ""}`}>
      <a
        href={target}
        class={OTAB_LINK}
        onClick={(event) => {
          if (!isPlainClick(event)) return;
          event.preventDefault();
          switchToTab(index);
        }}
      >
        <TabMark face={face} status={status} />
        <span>{face.label}</span>
        <TabDot status={status} />
      </a>
      <button
        type="button"
        class={OTAB_CLOSE}
        aria-label={`Close ${face.label}`}
        onClick={() => changeTabs((now) => closeTab(now, index))}
      >
        <Icon of={X} alone size={13} />
      </button>
    </li>
  );
}

/** Every open tab, by service, with what closes them. */
export function OpenTabs() {
  const list = useDetailsMenu();
  const { hashes } = tabs.value;
  const count = hashes.length - 1;
  const leftOut = tabsLeftOut.value;
  if (count < 1) return null;
  const finished = hashes.slice(1).filter((target) => statusOf(target).kind !== "running").length;
  const closeAll = (change: Parameters<typeof changeTabs>[0]) => {
    changeTabs(change);
    if (list.current) list.current.open = false;
  };
  return (
    <details class={OPENTABS} ref={list}>
      <summary title={`Every open tab, by service (${count})`}>
        <Icon of={Layers} />
        {leftOut ? `${leftOut} more` : `${count} ${count === 1 ? "tab" : "tabs"}`}
        <Icon of={ChevronDown} size={14} />
      </summary>
      <div class={`${JOBS_LIST} ${OTABS}`}>
        {tabGroups(hashes).map((group) => {
          const service = catalog.value?.services.find((each) => each.key === group.service);
          const title = groupLabel(group.service, catalog.value);
          const indexes = Array.from({ length: group.count }, (_, offset) => group.first + offset);
          return (
            <section key={group.service} aria-label={`${title} tabs`}>
              <h4 class={OTABS_HEAD}>
                {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={16} height={16} /> : null}
                <span>{title}</span>
                <button type="button" class={GHOST} onClick={() => closeAll((now) => closeService(now, group.service))}>
                  {`Close all ${group.count}`}
                </button>
              </h4>
              <ul>
                {indexes.map((index) => (
                  <TabLine key={`${hashes[index]}~${index}`} index={index} />
                ))}
              </ul>
            </section>
          );
        })}
        <div class={OTABS_FOOT}>
          <button
            type="button"
            class={GHOST}
            disabled={!finished}
            onClick={() => closeAll((now) => closeWhere(now, (target) => statusOf(target).kind !== "running"))}
          >
            {`Close finished tabs (${finished})`}
          </button>
          <button
            type="button"
            class={`${GHOST} aa-bad`}
            onClick={() => closeAll((now) => closeWhere(now, () => true))}
          >
            Close all tabs
          </button>
        </div>
      </div>
    </details>
  );
}

/** "2 ready": the tabs whose result arrived while you were elsewhere; a click opens the first, left to right. */
export function ReadyTabs() {
  const waiting = unseen.value;
  if (!waiting.size) return null;
  const first = tabs.value.hashes.find((target) => waiting.has(target));
  const failed = [...waiting.values()].filter((state) => state === "failed").length;
  const services = new Set([...waiting.keys()].map(serviceOf)).size;
  return (
    <a
      class={`${READY}${failed ? " aa-bad" : ""}`}
      href={first ?? "#/"}
      title={`Results not looked at yet in ${services === 1 ? "one service" : `${services} services`}: open the first`}
    >
      <Icon of={BellDot} />
      {`${waiting.size} ready`}
    </a>
  );
}
