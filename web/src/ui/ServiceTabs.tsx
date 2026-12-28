/**
 * The row of tabs a service's pages share, drawn by each of them: the service's name, a tab per page with a card on
 * hover saying what it answers, and at the right what the page puts there. It stays in view under the app's bar.
 */

import type { LucideIcon } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { Icon } from "./Icon";
import { useGlide } from "./motion";
import { pointerHandlers, type TipCard, WithTip } from "./TabTip";

const ROW = [
  "aa-service-tabs tw:sticky tw:top-[var(--bar)] tw:z-4 tw:flex tw:items-center tw:gap-2 tw:h-13 tw:-mt-7",
  "tw:border-b tw:border-line tw:bg-page",
].join(" ");
const NAME = "tw:mr-3 tw:text-[1.02rem] tw:font-semibold tw:text-ink tw:no-underline";
const TABS = [
  "tw:flex tw:self-stretch tw:gap-0.5 tw:-mb-px tw:[&_a]:relative tw:[&_a]:flex tw:[&_a]:items-center",
  "tw:[&_a]:px-3 tw:[&_a]:text-muted tw:[&_a]:text-[.92rem] tw:[&_a]:no-underline tw:[&_a]:whitespace-nowrap",
  "tw:[&_a:hover]:text-ink tw:[&_a.aa-on]:text-ink tw:[&_a.aa-on]:font-semibold",
  "tw:[&_a.aa-on::after]:absolute tw:[&_a.aa-on::after]:[content:''] tw:[&_a.aa-on::after]:inset-x-0",
  "tw:[&_a.aa-on::after]:bottom-0 tw:[&_a.aa-on::after]:h-0.5 tw:[&_a.aa-on::after]:bg-accent",
  "tw:[&_a.aa-on::after]:[transform-origin:0_0]",
  "tw:[&_a:focus-visible]:[outline:2px_solid_var(--focus)] tw:[&_a:focus-visible]:[outline-offset:-2px]",
].join(" ");

export interface ServiceTab {
  key: string;
  label: string;
  icon: LucideIcon;
  /** The question it answers, what it shows and what it reads, for its card. */
  about: string;
  shows: string[];
  reads: string;
  href: string;
  /** Said after its label: how many things it has open. */
  count?: number;
  /** Opens it another way than by its address (in a tab of the page's own). */
  onOpen?: () => void;
}

function TabLink({ tab, isOn }: { tab: ServiceTab; isOn: boolean }) {
  const { label, icon, about, shows, reads, href, count, onOpen } = tab;
  const card: TipCard = { title: label, icon, badge: isOn ? "Showing" : undefined, about, shows, reads };
  const open = (event: MouseEvent) => {
    if (!onOpen || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (!isOn) onOpen();
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={href}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
          onClick={open}
        >
          <Icon of={icon} />
          {label}
          {count ? <span class="tw:ml-1.5 tw:text-muted tw:font-normal tw:text-[.8rem]">{count}</span> : null}
        </a>
      )}
    </WithTip>
  );
}

/** The tabs alone, for a page with a row of its own to put them in. */
export function TabLinks({ label, tabs, on }: { label: string; tabs: ServiceTab[]; on: string }) {
  const bar = useGlide<HTMLElement>();
  return (
    <nav ref={bar} class={TABS} aria-label={label}>
      {tabs.map((tab) => (
        <TabLink key={tab.key} tab={tab} isOn={tab.key === on} />
      ))}
    </nav>
  );
}

interface ServiceTabsProps {
  /** The service's name, which opens `home`. */
  name: string;
  home: string;
  tabs: ServiceTab[];
  on: string;
  children?: ComponentChildren;
}

/** A service's tabs with `on` picked; `children` go at the row's right. */
export function ServiceTabs({ name, home, tabs, on, children }: ServiceTabsProps) {
  return (
    <div class={ROW}>
      <a class={NAME} href={home}>
        {name}
      </a>
      <TabLinks label={`${name}'s pages`} tabs={tabs} on={on} />
      {children ? <div class="tw:relative tw:ml-auto tw:flex tw:items-center tw:gap-2">{children}</div> : null}
    </div>
  );
}
