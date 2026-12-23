/**
 * An OpenSearch domain's or collection's page, loaded with import() the first time one opens, so the app's first load carries none of its
 * tabs or panels (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import type { Route } from "../../lib/route";
import { QUIET } from "../look";

interface StorePageProps {
  service: Service;
  route: Route;
}

/** The page of the store `route` names, once its code has loaded. */
export function LazyStorePage(props: StorePageProps) {
  const [page, setPage] = useState<ComponentType<StorePageProps> | null>(null);
  useEffect(() => {
    import("./StorePage").then((module) => setPage(() => module.StorePage));
  }, []);
  if (!page) return <p class={QUIET}>Opening it…</p>;
  const Page = page;
  return <Page {...props} />;
}
