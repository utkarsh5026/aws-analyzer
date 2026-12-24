/**
 * The row at the top of each of Bedrock's pages: its name, then Knowledge bases, Connections, Chat, Test and Models, and at its
 * right what the page puts there (Chat's History and New chat). It stays in view under the app's bar.
 */

import { BookOpen, Cpu, FlaskConical, type LucideIcon, MessageSquare, Waypoints } from "lucide-preact";
import type { ComponentChildren } from "preact";
import {
  BEDROCK_TABS,
  type BedrockTab,
  bedrockPage,
  CHAT_PAGE,
  CONNECTIONS_PAGE,
  MODELS_PAGE,
  TEST_PAGE,
} from "../../lib/bedrock";
import { KB_LIST_PAGE } from "../../lib/kbList";
import { Icon } from "../Icon";
import { useGlide } from "../motion";
import { pointerHandlers, type TipCard, WithTip } from "../TabTip";

const ROW = [
  "aa-bedrock-tabs tw:sticky tw:top-[var(--bar)] tw:z-4 tw:flex tw:items-center tw:gap-2 tw:h-13 tw:-mt-7",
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
const ICONS: Record<string, LucideIcon> = {
  [KB_LIST_PAGE]: BookOpen,
  [CONNECTIONS_PAGE]: Waypoints,
  [CHAT_PAGE]: MessageSquare,
  [TEST_PAGE]: FlaskConical,
  [MODELS_PAGE]: Cpu,
};

function TabLink({ tab, isOn }: { tab: BedrockTab; isOn: boolean }) {
  const drawing = ICONS[tab.key] ?? BookOpen;
  const card: TipCard = {
    title: tab.label,
    icon: drawing,
    badge: isOn ? "Showing" : undefined,
    about: tab.about,
    shows: tab.shows,
    reads: tab.reads,
  };
  return (
    <WithTip card={card}>
      {(target) => (
        <a
          {...pointerHandlers(target)}
          aria-describedby={target.describedBy}
          href={bedrockPage(tab.key)}
          class={isOn ? "aa-on" : ""}
          aria-current={isOn ? "page" : undefined}
        >
          <Icon of={drawing} />
          {tab.label}
        </a>
      )}
    </WithTip>
  );
}

/** Bedrock's tabs with `on` picked; `children` go at the row's right. */
export function BedrockTabs({ on, children }: { on: string; children?: ComponentChildren }) {
  const bar = useGlide<HTMLElement>();
  return (
    <div class={ROW}>
      <a class={NAME} href={bedrockPage(KB_LIST_PAGE)}>
        Bedrock
      </a>
      <nav ref={bar} class={TABS} aria-label="Bedrock's pages">
        {BEDROCK_TABS.map((tab) => (
          <TabLink key={tab.key} tab={tab} isOn={tab.key === on} />
        ))}
      </nav>
      {children ? <div class="tw:relative tw:ml-auto tw:flex tw:items-center tw:gap-2">{children}</div> : null}
    </div>
  );
}
