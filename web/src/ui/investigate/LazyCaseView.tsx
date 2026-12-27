/** An investigation's case in a conversation, its component loaded with import() the first time one is drawn. */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { AgentCase } from "../../api/agent";
import { LOADING } from "../look";

interface CaseProps {
  found: AgentCase;
  isLive: boolean;
}

export function LazyCaseView(props: CaseProps) {
  const [view, setView] = useState<ComponentType<CaseProps> | null>(null);
  useEffect(() => {
    import("./CaseView").then((module) => setView(() => module.CaseView));
  }, []);
  if (!view) return <p class={LOADING}>Opening what it found…</p>;
  const View = view;
  return <View {...props} />;
}
