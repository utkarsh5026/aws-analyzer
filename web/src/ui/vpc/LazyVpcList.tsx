/**
 * The VPC list, loaded with import() the first time it opens, so the app's first load carries
 * none of it (the first load stays under the size budget in .claude/skills/web/SKILL.md).
 */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Service } from "../../api/types";
import { QUIET } from "../look";

interface VpcListProps {
  service: Service;
  args: Record<string, string>;
}

/** The VPC list, once its code has loaded. */
export function LazyVpcList(props: VpcListProps) {
  const [page, setPage] = useState<ComponentType<VpcListProps> | null>(null);
  useEffect(() => {
    import("./VpcList").then((module) => setPage(() => module.VpcList));
  }, []);
  if (!page) return <p class={QUIET}>Opening the VPCs…</p>;
  const Page = page;
  return <Page {...props} />;
}
