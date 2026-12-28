/**
 * What the notification centre says, as plain data: how many weren't looked at, the list by day, how a failure stands,
 * and which ones the page on screen shows already, so nobody has to tick off what they've just read.
 */

import type { Notification, NotificationList } from "../api/notifications";
import { isSameRoute, parseRoute } from "./route";
import { clockAt, WATCH_PAGE } from "./watch";

const MOST_COUNTED = 99;
const TOLD_IN_CORNER = new Set([
  "invoke",
  "execution",
  "sync",
  "glue_run",
  "training_job",
  "pipeline_run",
  "deployment",
  "agent",
  "chat",
]);

/** The ones not looked at yet. */
export function unread(notifications: Notification[]): Notification[] {
  return notifications.filter((each) => !each.is_read);
}

/** A count as the bell shows it: '3', '99+'. */
export function countWords(count: number): string {
  return count > MOST_COUNTED ? `${MOST_COUNTED}+` : String(count);
}

/** The bell in words, for whoever can't see its count. */
export function bellWords(count: number): string {
  return count ? `Notifications, ${count} not looked at` : "Notifications";
}

function daysBetween(earlier: Date, later: Date): number {
  const [from, to] = [earlier, later].map((day) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
  return ((to ?? 0) - (from ?? 0)) / 86_400_000;
}

/** The day of a moment on the reader's calendar: 'Today', 'Yesterday', '24 Dec'. */
export function dayOf(iso: string, now: Date): string {
  const at = new Date(iso);
  const days = daysBetween(at, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** The list cut into days, in the order it comes in (newest first). */
export function byDay(notifications: Notification[], now: Date): { day: string; items: Notification[] }[] {
  const days: { day: string; items: Notification[] }[] = [];
  for (const each of notifications) {
    const day = dayOf(each.at, now);
    const last = days.at(-1);
    if (last?.day === day) last.items.push(each);
    else days.push({ day, items: [each] });
  }
  return days;
}

/** How a failure stands, '' for what happened once: 'Back to normal by 14:20', as it's noticed a little after. */
export function standing(notification: Notification, now: Date): string {
  if (notification.state === "going_on") return "Not recovered yet";
  if (notification.state === "let_go") return "No longer watched";
  if (notification.state !== "recovered" || !notification.ended_at) return "";
  const day = dayOf(notification.ended_at, now);
  const isSameDay = day === dayOf(notification.at, now);
  return `Back to normal by ${isSameDay ? "" : `${day.toLowerCase()} `}${clockAt(notification.ended_at)}`;
}

/** A title cut into what it's about and what happened to it: 'orders-etl' and 'Failing'; no name when it has none. */
export function titleParts({ title, thing }: Notification): { name: string; said: string } {
  const cut = title.indexOf(": ");
  if (!thing || cut < 0) return { name: "", said: title };
  return { name: title.slice(0, cut), said: title.slice(cut + 2) };
}

/** How long a failure lasted, or has so far: '12 min'. */
export function lasted(notification: Notification, now = Date.now()): string {
  const end = notification.ended_at ? Date.parse(notification.ended_at) : now;
  return spanWords((end - Date.parse(notification.at)) / 1000);
}

/** A stretch of time in its largest unit: '8 s', '12 min', '3 h', '2 days'. */
export function spanWords(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole} s`;
  if (whole < 3600) return `${Math.floor(whole / 60)} min`;
  if (whole < 2 * 86_400) return `${Math.floor(whole / 3600)} h`;
  return `${Math.floor(whole / 86_400)} days`;
}

/** What the corner and the desktop say of these: news of something started that ended since `before`, not looked at.
 *  A copy or an upload has its own tray, and Watch and commands raise their own. */
export function justEnded(before: NotificationList, now: NotificationList): Notification[] {
  const known = new Set(before.notifications.map((each) => each.id));
  return unread(now.notifications).filter((each) => TOLD_IN_CORNER.has(each.source) && !known.has(each.id));
}

/** Whether a page shows what a notification says: the page it opens, or the wall for what it still has on it. */
function isShownAt(address: string, notification: Notification): boolean {
  if (isSameRoute(address, notification.href)) return true;
  const isOnWall = notification.source === "watch" && ["", "going_on"].includes(notification.state);
  return isOnWall && parseRoute(address).service === WATCH_PAGE;
}

/** The IDs of the ones not looked at yet that the page at `address` shows. */
export function shownAt(address: string, notifications: Notification[]): string[] {
  return unread(notifications)
    .filter((each) => isShownAt(address, each))
    .map((each) => each.id);
}
