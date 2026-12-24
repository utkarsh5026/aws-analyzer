/**
 * The table list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface TableListProps {
  service: Service;
  args: Record<string, string>;
}

/** The table list, once its code has loaded. */
export function LazyTableList(props: TableListProps) {
  const [page, setPage] = useState<ComponentType<TableListProps> | null>(null);
  useEffect(() => {
    import("./TableList").then((module) => setPage(() => module.TableList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the tables…</p>;
  const Page = page;
  return <Page {...props} />;
}
