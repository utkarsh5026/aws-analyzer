/** The wall, loaded with import() the first time the Watch tab opens, so the app's first load doesn't carry it. */

import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LOADING } from "../look";

/** The wall of watched things, once its code has loaded. */
export function LazyWatchPage() {
  const [page, setPage] = useState<ComponentType | null>(null);
  useEffect(() => {
    import("./WatchPage").then((module) => setPage(() => module.WatchPage));
  }, []);
  if (!page) return <p class={LOADING}>Opening the wall…</p>;
  const Page = page;
  return <Page />;
}
