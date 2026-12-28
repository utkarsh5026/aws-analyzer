/**
 * What's followed to its end for the reader, pure: how a running thing is named (the server's
 * server/notifications/endings.py), when it's followed by itself, and what to say when they move on while it runs.
 */

import type { NotificationList, UnderWay } from "../api/notifications";
import { parseRoute } from "./route";

const REMEMBERED_MOST = 50;
const PROMISED = new Set(["invoke", "execution", "sync", "glue_run", "training_job", "pipeline_run", "deployment"]);

export type FollowKind = "execution" | "sync" | "glue_run" | "training_job" | "pipeline_run" | "deployment";

/** One running thing: its kind, and what names it, in the order the server takes it. */
export interface Followable {
  kind: FollowKind;
  parts: string[];
}

/** The ID its notification has, under way and once it has ended. */
export function followId({ kind, parts }: Followable): string {
  return [kind, ...parts].join("|");
}

/** The IDs kept in the browser; none when there are none or they can't be read. */
export function idsFromText(text: string | null): string[] {
  try {
    const kept: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(kept) ? kept.filter((each) => typeof each === "string") : [];
  } catch {
    return [];
  }
}

/** The IDs with this one put last or taken out, the oldest forgotten past the most that are kept. */
export function withLetGo(ids: string[], id: string, isLetGo: boolean): string[] {
  const others = ids.filter((each) => each !== id);
  return isLetGo ? [...others, id].slice(-REMEMBERED_MOST) : others;
}

/** Whether two addresses are on the same page, whichever tab or part of it each shows. */
export function isSamePage(first: string, second: string): boolean {
  const [one, other] = [parseRoute(first), parseRoute(second)];
  return one.service === other.service && one.command === other.command && one.name === other.name;
}

interface Leaving {
  /** What the part that's gone followed, by ID. */
  ids: string[];
  /** The page it was on, and the one shown now. */
  from: string;
  to: string;
  /** What parts of the page shown now follow. */
  followed: readonly string[];
}

/** What still runs and was left behind: not what the page shown now is about, or follows itself. */
export function leftBehind(list: NotificationList | null, { ids, from, to, followed }: Leaving): UnderWay[] {
  if (!list || isSamePage(from, to)) return [];
  return list.under_way.filter(
    (each) =>
      ids.includes(each.id) && PROMISED.has(each.source) && !followed.includes(each.id) && !isSamePage(each.href, to),
  );
}

/** What the corner promises of what was left behind. */
export function promiseWords(going: UnderWay[]): { title: string; more: string } {
  const [first] = going;
  if (going.length === 1 && first) return { title: "I'll tell you when it's done", more: first.title };
  return {
    title: `I'll tell you as each of the ${going.length} ends`,
    more: first ? `${first.title}, and the rest` : "",
  };
}
