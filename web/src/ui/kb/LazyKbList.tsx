/**
 * The knowledge base list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface KbListProps {
  service: Service;
  args: Record<string, string>;
}

/** The knowledge base list, once its code has loaded. */
export function LazyKbList(props: KbListProps) {
  const [page, setPage] = useState<ComponentType<KbListProps> | null>(null);
  useEffect(() => {
    import("./KbList").then((module) => setPage(() => module.KbList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the knowledge bases…</p>;
  const Page = page;
  return <Page {...props} />;
}
