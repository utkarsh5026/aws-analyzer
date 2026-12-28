/**
 * The notification centre as the page knows it. The server keeps the list and what's under way; the wall, which the
 * page asks for all the time, carries its revision, so the list is only asked for again when it changed, and every few
 * seconds while something the reader started is under way. What the page on screen shows is marked as looked at by
 * itself; what ended out of sight is told in the corner, and by the browser while the page is hidden.
 */

import { effect, signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { api, apiDelete } from "./api/client";
import type { Notification, NotificationList, UnderWay } from "./api/notifications";
import { dismissLater } from "./corner";
import { notifyDesktop } from "./desktopNotice";
import { leftBehind } from "./lib/follows";
import { justEnded, shownAt } from "./lib/notifications";
import { hash } from "./state";
import { wall } from "./watch";

const UNDER_WAY_MS = 2000;
const HIDDEN_MS = 6000;
const GOOD_NEWS_STAYS_MS = 10_000;
const PROMISE_STAYS_MS = 8_000;
const MOST_TOLD = 3;

/** The list, null until the server first answers. */
export const notificationList = signal<NotificationList | null>(null);

/** Why the last request failed, '' when it didn't. */
export const notificationsError = signal("");

/** What's told in the corner now, newest first. */
export const toldNow = signal<Notification[]>([]);

/** What the reader just left running, which the corner promises to tell the end of. */
export const promised = signal<UnderWay[]>([]);
const promisedBefore = new Set<string>();

/** Whether the bell's list is open, which says it all, so that the corner needn't. */
export const isBellOpen = signal(false);

/** What a part of the page on screen follows itself, by ID: news of these is no news here. */
const followedHere = signal<readonly string[]>([]);

/** A command that finished on another tab. */
export interface EndedCommand {
  job: string;
  service: string;
  call: string;
  href: string;
  seconds: number;
  is_failed: boolean;
}

/** An upload that's over: how many of its files got to `folder`, and why the first that didn't, didn't. */
export interface EndedUpload {
  upload: string;
  folder: string;
  landed: number;
  missing: number;
  why: string;
}

/** The ID the server keeps a finished command under. */
export function commandNotification(job: string): string {
  return `command|${job}`;
}

let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function isOnScreen(): boolean {
  return document.visibilityState === "visible";
}

/** The ones the reader is looking at: what their page shows, and what a part of it follows. */
function inSight(list: NotificationList): string[] {
  if (!isOnScreen()) return [];
  const followed = list.notifications.filter((each) => !each.is_read && followedHere.value.includes(each.id));
  return [...shownAt(hash.value, list.notifications), ...followed.map((each) => each.id)];
}

/** Takes one out of the corner. */
export function dismissTold(id: string) {
  toldNow.value = toldNow.value.filter((each) => each.id !== id);
}

function tell(news: Notification) {
  toldNow.value = [news, ...toldNow.value.filter((each) => each.id !== news.id)].slice(0, MOST_TOLD);
  if (news.tone === "ok") dismissLater(() => dismissTold(news.id), GOOD_NEWS_STAYS_MS);
  notifyDesktop(`aws-analyzer ${news.id}`, news.title, news.more, news.href);
}

function show(next: NotificationList) {
  const before = notificationList.peek();
  const seen = new Set(inSight(next));
  if (before) for (const news of justEnded(before, next).reverse()) if (!seen.has(news.id)) tell(news);
  notificationList.value = next;
  notificationsError.value = "";
}

/** Asks again in a while, for as long as something is under way. */
function askLater() {
  clearTimeout(timer);
  if (!notificationList.peek()?.under_way.length) return;
  timer = setTimeout(expectNews, isOnScreen() ? UNDER_WAY_MS : HIDDEN_MS);
}

/** Runs one request about the list; an answer a later request overtook is dropped. */
async function request(send: () => Promise<NotificationList>) {
  const mine = ++asked;
  try {
    const answer = await send();
    if (mine === asked) show(answer);
  } catch (problem) {
    if (mine === asked) notificationsError.value = problem instanceof Error ? problem.message : String(problem);
  } finally {
    if (mine === asked) askLater();
  }
}

/** Shows a list that another request answered with (following something), and goes on from there. */
export function takeList(answer: NotificationList) {
  asked += 1;
  show(answer);
  askLater();
}

/** Asks for the list now: something was just started, or should have ended. */
export function expectNews() {
  void request(() => api<NotificationList>("api/notifications"));
}

function changeHere(change: (all: Notification[]) => Notification[]) {
  const now = notificationList.peek();
  if (now) notificationList.value = { ...now, notifications: change(now.notifications) };
}

/** Marks these as looked at, or all of them, here at once and then on the server. */
export function markRead(ids?: string[]) {
  const isMeant = (each: Notification) => !each.is_read && (!ids || ids.includes(each.id));
  if (ids && !ids.length) return;
  changeHere((all) => all.map((each) => (isMeant(each) ? { ...each, is_read: true } : each)));
  void request(() => api<NotificationList>("api/notifications/read", { ids: ids ?? null }));
}

/** Forgets everything but the failures still going on. */
export function clearNotifications() {
  void request(() => apiDelete<NotificationList>("api/notifications"));
}

/** Keeps that a command finished while its tab wasn't the one shown. */
export function keepCommand(ended: EndedCommand) {
  void request(() => api<NotificationList>("api/notifications/command", ended));
}

/** Keeps that an upload is over. */
export function keepUpload(ended: EndedUpload) {
  void request(() => api<NotificationList>("api/notifications/upload", ended));
}

/** Takes the promise out of the corner. */
export function dismissPromise() {
  promised.value = [];
}

/** Says once of each thing the reader leaves running that its end will be told, wherever they are by then. */
function promiseWhatsLeft(ids: string[], from: string) {
  const leaving = { ids, from, to: hash.peek(), followed: followedHere.peek() };
  const left = leftBehind(notificationList.peek(), leaving).filter((each) => !promisedBefore.has(each.id));
  if (!left.length) return;
  for (const each of left) promisedBefore.add(each.id);
  promised.value = left;
  dismissLater(() => {
    if (promised.peek() === left) dismissPromise();
  }, PROMISE_STAYS_MS);
}

/**
 * Says that the part of the page calling it follows things the reader started, by their notifications' IDs: their ends
 * are drawn there, so while that's on screen they aren't told in the corner too.
 */
export function useAllFollowedHere(ids: string[]) {
  const key = ids.join("\n");
  useEffect(() => {
    if (!key) return;
    const mine = key.split("\n");
    const from = hash.peek();
    followedHere.value = [...followedHere.value, ...mine];
    expectNews();
    return () => {
      const left = [...followedHere.value];
      for (const id of mine) left.splice(left.indexOf(id), 1);
      followedHere.value = left;
      setTimeout(() => promiseWhatsLeft(mine, from));
    };
  }, [key]);
}

/** useAllFollowedHere for one thing, '' for nothing. */
export function useFollowedHere(id: string) {
  useAllFollowedHere(id ? [id] : []);
}

/** Marks as looked at what's in sight, and takes what was looked at out of the corner. */
function readWhatsShown() {
  const list = notificationList.value;
  if (!list) return;
  const seen = inSight(list);
  if (seen.length) markRead(seen);
  const waiting = new Set(list.notifications.filter((each) => !each.is_read).map((each) => each.id));
  const told = toldNow.peek().filter((each) => waiting.has(each.id));
  if (told.length !== toldNow.peek().length) toldNow.value = told;
}

/** Starts following the list, once, when the page is drawn. */
export function followNotifications() {
  effect(() => {
    const revision = wall.value?.notified;
    if (revision && revision !== notificationList.peek()?.revision) expectNews();
  });
  effect(readWhatsShown);
  document.addEventListener("visibilitychange", readWhatsShown);
}
