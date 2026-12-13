/**
 * API Gateway's API list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface ApiListProps {
  service: Service;
  args: Record<string, string>;
}

/** The API list, once its code has loaded. */
export function LazyApiList(props: ApiListProps) {
  const [page, setPage] = useState<ComponentType<ApiListProps> | null>(null);
  useEffect(() => {
    import("./ApiList").then((module) => setPage(() => module.ApiList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the APIs…</p>;
  const Page = page;
  return <Page {...props} />;
}
