/**
 * Following something to its end for the reader: the server asks AWS about it until it's over, whatever page is open by
 * then, and tells through the bell and the corner (notifications.ts).
 */

import { api, apiDelete } from "./api/client";
import type { NotificationList } from "./api/notifications";
import { type Followable, followId } from "./lib/follows";
import { takeList } from "./notifications";
import { rememberLetGo } from "./state";

const FOLLOW = "api/notifications/follow";

/** Follows a running thing; throws an Error with the server's words when it can't be. */
export async function follow(thing: Followable) {
  rememberLetGo(followId(thing), false);
  takeList(await api<NotificationList>(FOLLOW, thing));
}

/** Follows it no longer, and not by itself the next time it's opened either. */
export async function letGoOf(id: string) {
  rememberLetGo(id, true);
  takeList(await apiDelete<NotificationList>(`${FOLLOW}?id=${encodeURIComponent(id)}`));
}
