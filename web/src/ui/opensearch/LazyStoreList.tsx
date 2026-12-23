/**
 * The OpenSearch list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface StoreListProps {
  service: Service;
  args: Record<string, string>;
}

/** The OpenSearch list, once its code has loaded. */
export function LazyStoreList(props: StoreListProps) {
  const [page, setPage] = useState<ComponentType<StoreListProps> | null>(null);
  useEffect(() => {
    import("./StoreList").then((module) => setPage(() => module.StoreList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the collections and domains…</p>;
  const Page = page;
  return <Page {...props} />;
}
