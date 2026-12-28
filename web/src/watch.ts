/**
 * The watched things as the page knows them: the wall, asked for from the server again and again (often on the Watch
 * tab, less elsewhere, seldom while the browser shows another tab), what adding and removing does, and the notices
 * when something starts needing attention or comes back. The server does the watching; asking reads nothing from AWS.
 */

import { effect, signal } from "@preact/signals";
import { api, apiDelete } from "./api/client";
import type { Wall, WatchEvent } from "./api/watch";
import { dismissLater } from "./corner";
import { askToNotify, notifyDesktop } from "./desktopNotice";
import { eventKey, isWaiting, newsSince, noticeWords, tileOf, WATCH_PAGE, type Watchable } from "./lib/watch";
import { catalog, currentRoute, hash } from "./state";

const HEARD_KEY = "aa-watch-heard";
const MOST_NOTICES = 3;
const RECOVERED_MS = 8000;
const REFUSED_MS = 8000;
const READING_MS = 1000;
const WALL_MS = 5000;
const ELSEWHERE_MS = 15_000;
const IDLE_MS = 60_000;

/** The wall, null until the server first answers. */
export const wall = signal<Wall | null>(null);

/** Why the server couldn't be asked, '' when it answers. */
export const wallError = signal("");

/** A notice in the corner: something started needing attention, came back, or couldn't be watched. */
export interface WatchNotice {
  id: string;
  service: string;
  /** What happened to the thing, '' when it couldn't be watched. */
  what: WatchEvent["what"] | "";
  tone: "bad" | "ok";
  title: string;
  more: string;
  /** Whether it leads to the Watch tab. */
  isNews: boolean;
  /** What the notification centre keeps it as, '' when it keeps nothing of it. */
  kept: string;
}

export const watchNotices = signal<WatchNotice[]>([]);

let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;

function heard(): string {
  try {
    return localStorage.getItem(HEARD_KEY) ?? "";
  } catch {
    return "";
  }
}

function hear(at: string) {
  try {
    localStorage.setItem(HEARD_KEY, at);
  } catch {
    return;
  }
}

/** Whether the wall is what's on screen: nothing it says needs a notice then. */
function isOnWall(): boolean {
  return currentRoute().service === WATCH_PAGE && document.visibilityState === "visible";
}

/** Takes a watch notice away. */
export function dismissWatchNotice(id: string) {
  watchNotices.value = watchNotices.value.filter((notice) => notice.id !== id);
}

function raise(notice: WatchNotice, staysFor?: number) {
  const others = watchNotices.value.filter((each) => each.id !== notice.id);
  watchNotices.value = [notice, ...others].slice(0, MOST_NOTICES);
  if (staysFor) dismissLater(() => dismissWatchNotice(notice.id), staysFor);
}

function tell(event: WatchEvent) {
  const { title, more, isBad } = noticeWords(event);
  const id = eventKey(event);
  const tone = isBad ? "bad" : "ok";
  const kept = event.notification;
  raise(
    { id, service: event.service, what: event.what, tone, title, more, isNews: true, kept },
    event.what === "recovered" ? RECOVERED_MS : undefined,
  );
  notifyDesktop(`aws-analyzer ${id}`, title, more, `#/${WATCH_PAGE}`);
}

function show(next: Wall) {
  const news = newsSince(next.events, heard());
  const last = next.events.at(-1);
  if (last) hear(last.at);
  if (!isOnWall()) news.forEach(tell);
  wall.value = next;
  wallError.value = "";
}

function pause(): number {
  const tiles = wall.value?.tiles ?? [];
  if (tiles.some((tile) => tile.reading.state === "reading")) return READING_MS;
  if (document.visibilityState === "hidden") return isWaiting(wall.value) ? ELSEWHERE_MS : IDLE_MS;
  if (isOnWall()) return WALL_MS;
  return tiles.length ? ELSEWHERE_MS : IDLE_MS;
}

function askLater() {
  clearTimeout(timer);
  timer = setTimeout(askNow, pause());
}

/** Runs one request about the wall; an answer that a later request overtook is dropped. */
async function request(send: () => Promise<Wall>) {
  const mine = ++asked;
  try {
    const answer = await send();
    if (mine === asked) show(answer);
  } finally {
    askLater();
  }
}

async function askNow() {
  try {
    await request(() => api<Wall>("api/watch"));
  } catch (problem) {
    wallError.value = problem instanceof Error ? problem.message : String(problem);
  }
}

function refused(problem: unknown, thing: string) {
  const more = problem instanceof Error ? problem.message : String(problem);
  const service = wall.value?.kinds.find((each) => thing.startsWith(each.kind))?.service ?? "";
  const id = `refused ${thing}`;
  raise({ id, service, what: "", tone: "bad", title: "That didn't work", more, isNews: false, kept: "" }, REFUSED_MS);
}

/** The tile that watches a thing, if one does. */
export function watchedAs(thing: Watchable) {
  return tileOf(wall.value, thing, catalog.value?.region ?? "");
}

/** Watches one more thing; what the server refuses is said in a notice. */
export async function watchThing(thing: Watchable) {
  try {
    await request(() => api<Wall>("api/watch", thing));
  } catch (problem) {
    refused(problem, `${thing.kind} ${thing.name}`);
  }
}

/** Watches several things, one after the other; each one refused is said in a notice. */
export async function watchAll(things: Watchable[]) {
  for (const thing of things) await watchThing(thing);
}

/** Runs one request about a saved set; whether it worked, a refusal being said in a notice. */
async function aboutSet(name: string, send: () => Promise<Wall>): Promise<boolean> {
  try {
    await request(send);
    return true;
  } catch (problem) {
    refused(problem, `set ${name}`);
    return false;
  }
}

/** Saves the wall as a set, in place of one of that name. */
export function saveSet(name: string) {
  return aboutSet(name, () => api<Wall>("api/watch/sets", { name }));
}

/** Puts a set's things on the wall in place of what's there. */
export function openSet(name: string) {
  return aboutSet(name, () => api<Wall>("api/watch/sets/open", { name }));
}

/** Deletes a set; what's on the wall stays. */
export function forgetSet(name: string) {
  return aboutSet(name, () => apiDelete<Wall>(`api/watch/sets?name=${encodeURIComponent(name)}`));
}

/** Stops watching the thing of a tile. */
export async function unwatch(tileId: string) {
  dismissWatchNotice(tileId);
  try {
    await request(() => apiDelete<Wall>(`api/watch?id=${encodeURIComponent(tileId)}`));
  } catch (problem) {
    refused(problem, tileId);
  }
}

/** Tells once when something of a thing is over, watching the thing too; `about` names one execution of it. */
export async function tellWhen(thing: Watchable, wait: string, about = "") {
  askToNotify();
  try {
    await request(() => api<Wall>("api/watch/waits", { ...thing, wait, about }));
  } catch (problem) {
    refused(problem, `${thing.kind} ${thing.name}`);
  }
}

/** Takes one thing to tell away. */
export async function forgetWait(tileId: string, waitId: string) {
  dismissWatchNotice(`${tileId} ${waitId}`);
  try {
    await request(() => apiDelete<Wall>(`api/watch/waits?${new URLSearchParams({ id: tileId, wait: waitId })}`));
  } catch (problem) {
    refused(problem, tileId);
  }
}

/** Starts asking for the wall, once, when the page is drawn; opening the Watch tab or coming back asks at once. */
export function followWall() {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") askNow();
  });
  effect(() => {
    const isWall = hash.value.startsWith(`#/${WATCH_PAGE}`);
    if (!isWall) return;
    watchNotices.value = watchNotices.peek().filter((notice) => !notice.isNews);
    askNow();
  });
  askNow();
}
