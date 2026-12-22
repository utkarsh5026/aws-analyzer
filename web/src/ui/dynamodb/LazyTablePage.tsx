/**
 * A DynamoDB table's page, loaded with import() the first time one opens, so the app's first load carries none of its
 * item list or panels (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface TablePageProps {
  service: Service;
  route: Route;
}

/** The page of the table `route` names, once its code has loaded. */
export function LazyTablePage(props: TablePageProps) {
  const [page, setPage] = useState<ComponentType<TablePageProps> | null>(null);
  useEffect(() => {
    import("./TablePage").then((module) => setPage(() => module.TablePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening the table…</p>;
  const Page = page;
  return <Page {...props} />;
}
