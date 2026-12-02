/**
 * Two buttons in the bar for the tabs as a whole: Tabs, which opens every open tab listed by service (each with its
 * status and a close button, each service with Close all, then Close finished and Close all tabs), and, while results
 * wait to be looked at, "2 ready", which goes to the first of them.
 */

import { BellDot, Layers, X } from "lucide-preact";
import { useRef } from "preact/hooks";
import { closeService, closeTab, closeWhere, serviceOf, tabGroups } from "../lib/tabs";
import { catalog, changeTabs, tabs } from "../state";
import { unseen } from "../tabActivity";
import { Icon } from "./Icon";
import { statusOf, TabDot, TabMark, tabFace } from "./TabStrip";

function TabLine({ index }: { index: number }) {
  const target = tabs.value.hashes[index] ?? "";
  const face = tabFace(target, catalog.value);
  const status = statusOf(target);
  return (
    <li class={`aa-otab${index === tabs.value.active ? " aa-on" : ""}`}>
      <a href={target} class="aa-otab-link">
        <TabMark face={face} status={status} />
        <span>{face.label}</span>
        <TabDot status={status} />
      </a>
      <button
        type="button"
        class="aa-otab-close"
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
  const list = useRef<HTMLDetailsElement>(null);
  const { hashes } = tabs.value;
  const count = hashes.length - 1;
  if (count < 1) return null;
  const finished = hashes.slice(1).filter((target) => statusOf(target).kind !== "running").length;
  const closeAll = (change: Parameters<typeof changeTabs>[0]) => {
    changeTabs(change);
    if (list.current) list.current.open = false;
  };
  return (
    <details class="aa-opentabs" ref={list}>
      <summary title="Every open tab, by service">
        <Icon of={Layers} />
        {`${count} ${count === 1 ? "tab" : "tabs"}`}
      </summary>
      <div class="aa-jobs-list aa-otabs">
        {tabGroups(hashes).map((group) => {
          const service = catalog.value?.services.find((each) => each.key === group.service);
          const title = service?.title ?? group.service;
          const indexes = Array.from({ length: group.count }, (_, offset) => group.first + offset);
          return (
            <section key={group.service} aria-label={`${title} tabs`}>
              <h4 class="aa-otabs-head">
                {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={16} height={16} /> : null}
                <span>{title}</span>
                <button
                  type="button"
                  class="aa-ghost"
                  onClick={() => closeAll((now) => closeService(now, group.service))}
                >
                  {`Close all ${group.count}`}
                </button>
              </h4>
              <ul>
                {indexes.map((index) => (
                  <TabLine key={hashes[index]} index={index} />
                ))}
              </ul>
            </section>
          );
        })}
        <div class="aa-otabs-foot">
          <button
            type="button"
            class="aa-ghost"
            disabled={!finished}
            onClick={() => closeAll((now) => closeWhere(now, (target) => statusOf(target).kind !== "running"))}
          >
            {`Close finished tabs (${finished})`}
          </button>
          <button type="button" class="aa-ghost aa-bad" onClick={() => closeAll((now) => closeWhere(now, () => true))}>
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
      class={`aa-ready${failed ? " aa-bad" : ""}`}
      href={first ?? "#/"}
      title={`Results not looked at yet in ${services === 1 ? "one service" : `${services} services`}: open the first`}
    >
      <Icon of={BellDot} />
      {`${waiting.size} ready`}
    </a>
  );
}
