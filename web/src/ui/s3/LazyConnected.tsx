/** A bucket's Connected to tab, loaded with import() the first time it opens: the app's first load carries no map. */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { QUIET } from "../look";
import type { ConnectedProps } from "./ConnectedTab";

export function LazyConnectedTab(props: ConnectedProps) {
  const [Tab, setTab] = useState<ComponentType<ConnectedProps> | null>(null);
  useEffect(() => {
    import("./ConnectedTab").then((module) => setTab(() => module.ConnectedTab));
  }, []);
  return Tab ? <Tab {...props} /> : <p class={QUIET}>Opening the map…</p>;
}
