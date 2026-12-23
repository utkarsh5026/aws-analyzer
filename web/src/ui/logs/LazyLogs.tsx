/**
 * The CloudWatch Logs pages, loaded with import() the first time one opens, so the app's first load carries none of
 * them (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface TabProps {
  service: Service;
  args: Record<string, string>;
  tabKey: string;
}

function LazyTab(props: TabProps) {
  const [page, setPage] = useState<ComponentType<TabProps> | null>(null);
  useEffect(() => {
    import("./LogsTabPage").then((module) => setPage(() => module.LogsTabPage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the logs…</p>;
  const Page = page;
  return <Page {...props} />;
}

/** The page drawn on tab `key`, as the component a service page is (ui/pages.ts). */
export function logsTabPage(key: string): ComponentType<{ service: Service; args: Record<string, string> }> {
  return function TabPage({ service, args }) {
    return <LazyTab service={service} args={args} tabKey={key} />;
  };
}
