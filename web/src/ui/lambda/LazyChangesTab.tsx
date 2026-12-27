/**
 * A Lambda function's Changes tab, loaded with import() the first time it opens, so the app's first load carries none
 * of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface ChangesTabProps {
  service: Service;
  name: string;
  args: Record<string, string>;
}

/** What changed between two versions of the function, once the tab's code has loaded. */
export function LazyChangesTab(props: ChangesTabProps) {
  const [tab, setTab] = useState<ComponentType<ChangesTabProps> | null>(null);
  useEffect(() => {
    import("./ChangesTab").then((module) => setTab(() => module.ChangesTab));
  }, []);
  if (!tab) return <p class={QUIET}>Opening its changes…</p>;
  const Tab = tab;
  return <Tab {...props} />;
}
