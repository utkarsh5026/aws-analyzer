/**
 * Step Functions' state machine list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface MachineListProps {
  service: Service;
  args: Record<string, string>;
}

/** The state machine list, once its code has loaded. */
export function LazyMachineList(props: MachineListProps) {
  const [page, setPage] = useState<ComponentType<MachineListProps> | null>(null);
  useEffect(() => {
    import("./MachineList").then((module) => setPage(() => module.MachineList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the state machines…</p>;
  const Page = page;
  return <Page {...props} />;
}
