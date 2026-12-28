/**
 * The row at the top of each of Bedrock's pages: its name, then Knowledge bases, Connections, Chat, Test and Models, and at its
 * right what the page puts there (Chat's History and New chat). It stays in view under the app's bar.
 */

import { BookOpen, Cpu, FlaskConical, type LucideIcon, MessageSquare, Waypoints } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { BEDROCK_TABS, bedrockPage, CHAT_PAGE, CONNECTIONS_PAGE, MODELS_PAGE, TEST_PAGE } from "../../lib/bedrock";
import { KB_LIST_PAGE } from "../../lib/kbList";
import { type ServiceTab, ServiceTabs } from "../ServiceTabs";

const ICONS: Record<string, LucideIcon> = {
  [KB_LIST_PAGE]: BookOpen,
  [CONNECTIONS_PAGE]: Waypoints,
  [CHAT_PAGE]: MessageSquare,
  [TEST_PAGE]: FlaskConical,
  [MODELS_PAGE]: Cpu,
};

const TABS: ServiceTab[] = BEDROCK_TABS.map((tab) => ({
  ...tab,
  icon: ICONS[tab.key] ?? BookOpen,
  href: bedrockPage(tab.key),
}));

/** Bedrock's tabs with `on` picked; `children` go at the row's right. */
export function BedrockTabs({ on, children }: { on: string; children?: ComponentChildren }) {
  return (
    <ServiceTabs name="Bedrock" home={bedrockPage(KB_LIST_PAGE)} tabs={TABS} on={on}>
      {children}
    </ServiceTabs>
  );
}
