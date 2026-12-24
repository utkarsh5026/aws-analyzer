/**
 * The browser's Analytics, loaded with import() the first time it opens, so the app's first load carries none of it
 * (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../../api/types";
import { QUIET } from "../../look";

interface AnalyticsProps {
  service: Service;
  args: Record<string, string>;
}

/** Analytics, once its code has loaded. */
export function LazyAnalytics(props: AnalyticsProps) {
  const [page, setPage] = useState<ComponentType<AnalyticsProps> | null>(null);
  useEffect(() => {
    import("./Analytics").then((module) => setPage(() => module.Analytics));
  }, []);
  if (!page) return <p class={QUIET}>Opening Analytics…</p>;
  const Page = page;
  return <Page {...props} />;
}
