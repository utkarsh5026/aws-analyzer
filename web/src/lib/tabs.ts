/**
 * The tabs along the top, as plain data, kept the way a code editor keeps them: each tab is the address it shows, Home
 * is always the first and can't be closed. Moving inside a tab replaces its address; leaving Home, or asking for a new
 * tab, adds one, next to the other tabs of its service, so a service's tabs stay together as a group; an address
 * another tab already shows switches to it. A tab can be duplicated, so two tabs may show one address; which one is
 * shown is kept by its place, `active`, never looked up by its address. The Watch tab and the code editor's are pinned
 * beside Home and aren't among the addresses: while one is shown, `active` is WATCH_PLACE or EDITOR_PLACE. The code
 * editor's address says what's open in it, so it's kept apart, in `editor`.
 */

import { homeOf } from "./bedrock";
import { parseRoute } from "./route";

export const HOME = "#/";
export const WATCH = "#/watch";
/** Where the Watch tab is: beside Home, outside the tabs that open and close. */
export const WATCH_PLACE = -1;
/** The code editor with nothing open in it. */
export const EDITOR = "#/editor";
/** Where the code editor's tab is: beside Watch. */
export const EDITOR_PLACE = -2;
export const MOST_TABS = 20;

export interface Tabs {
  hashes: string[];
  active: number;
  /** The code editor's address, with what's open in it; not said while nothing has been. */
  editor?: string;
}

/** Whether an address is the code editor's. */
export function isEditorHash(hash: string): boolean {
  return hash === EDITOR || hash.startsWith(`${EDITOR}?`);
}

/** The code editor's address, with what's open in it. */
export function editorHash(tabs: Tabs): string {
  return tabs.editor ?? EDITOR;
}

/** A run of tabs of one service, side by side in the strip: where it starts and how many it holds. */
export interface TabGroup {
  service: string;
  first: number;
  count: number;
}

/** Whether a tab must stay open when room is made: one still running, or one whose result hasn't been seen. */
export type IsKept = (hash: string) => boolean;

const NOTHING_KEPT: IsKept = () => false;

/** The address as the tabs keep it: '', '#' and '#/' are all Home. */
export function normalHash(hash: string): string {
  return hash === "" || hash === "#" ? HOME : hash;
}

/** The address of the tab shown. */
export function shownHash(tabs: Tabs): string {
  if (tabs.active === WATCH_PLACE) return WATCH;
  if (tabs.active === EDITOR_PLACE) return editorHash(tabs);
  return tabs.hashes[tabs.active] ?? HOME;
}

/** Just Home. */
export function startingTabs(): Tabs {
  return { hashes: [HOME], active: 0 };
}

/** The service a tab's address is about, '' for Home; Bedrock's test runs, whose commands are another key's, are Bedrock's. */
export function serviceOf(hash: string): string {
  return homeOf(parseRoute(hash).service);
}

/** Where a new tab of `service` goes: after the last tab of that service, else at the end. */
function placeFor(hashes: string[], service: string): number {
  for (let index = hashes.length - 1; index > 0; index--) {
    if (serviceOf(hashes[index] ?? "") === service) return index + 1;
  }
  return hashes.length;
}

/**
 * The tabs without the one at `index` (Home stays): the one after it is shown, else the one before. With
 * `shouldClose`, every tab it picks closes together, and the shown tab, if it closes, gives way the same way.
 */
export function closeWhere(tabs: Tabs, shouldClose: (hash: string, index: number) => boolean): Tabs {
  const closing = tabs.hashes.map((hash, index) => index > 0 && shouldClose(hash, index));
  if (!closing.some(Boolean)) return tabs;
  const keptPlaces = tabs.hashes.map((_, index) => index).filter((index) => !closing[index]);
  const hashes = tabs.hashes.filter((_, index) => !closing[index]);
  if (tabs.active < 0) return { ...tabs, hashes };
  const shownPlace = closing[tabs.active] ? placeAfterClosing(keptPlaces, tabs.active) : tabs.active;
  return { ...tabs, hashes, active: Math.max(0, keptPlaces.indexOf(shownPlace)) };
}

/** The tab shown once the shown one closes: the first kept after it, else the last kept before it, else Home. */
function placeAfterClosing(keptPlaces: number[], active: number): number {
  return keptPlaces.find((index) => index > active) ?? keptPlaces.findLast((index) => index < active) ?? 0;
}

/** The tabs without the one at `index` (Home stays). */
export function closeTab(tabs: Tabs, index: number): Tabs {
  return closeWhere(tabs, (_, each) => each === index);
}

/** Every tab but Home and the one at `index`, which is then shown. */
export function closeOthers(tabs: Tabs, index: number): Tabs {
  return closeWhere({ ...tabs, active: index }, (_, each) => each !== index);
}

/** The tabs right of the one at `index`, which is then shown. */
export function closeToTheRight(tabs: Tabs, index: number): Tabs {
  return closeWhere({ ...tabs, active: index }, (_, each) => each > index);
}

/** Every tab of one service. */
export function closeService(tabs: Tabs, service: string): Tabs {
  return closeWhere(tabs, (hash) => serviceOf(hash) === service);
}

/**
 * The tabs with room for one more: past MOST_TABS, the first tab from the left that isn't Home, isn't shown and isn't
 * kept closes. When every tab is kept, none closes and the strip goes past MOST_TABS rather than lose a result.
 */
function withRoom(tabs: Tabs, isKept: IsKept): Tabs {
  if (tabs.hashes.length < MOST_TABS) return tabs;
  const spare = tabs.hashes.findIndex((hash, index) => index > 0 && index !== tabs.active && !isKept(hash));
  return spare > 0 ? closeTab(tabs, spare) : tabs;
}

function withNewTab(tabs: Tabs, hash: string, isKept: IsKept): Tabs {
  const roomy = withRoom(tabs, isKept);
  const place = placeFor(roomy.hashes, serviceOf(hash));
  const hashes = [...roomy.hashes.slice(0, place), hash, ...roomy.hashes.slice(place)];
  return { ...tabs, hashes, active: place };
}

/**
 * The tabs with a second tab showing the address of the one at `index`, right after it, and shown. Home isn't
 * duplicated. Past MOST_TABS, a tab that `isKept` doesn't hold makes room, never the one duplicated.
 */
export function duplicateTab(tabs: Tabs, index: number, isKept: IsKept = NOTHING_KEPT): Tabs {
  const hash = tabs.hashes[index];
  if (index <= 0 || hash === undefined) return tabs;
  const roomy = withRoom({ ...tabs, active: index }, isKept);
  const place = roomy.active + 1;
  return { ...tabs, hashes: [...roomy.hashes.slice(0, place), hash, ...roomy.hashes.slice(place)], active: place };
}

/**
 * The tabs with the code editor shown at `target`. With `stays`, the tab shown now goes to that address first: what it
 * showed has moved to the editor.
 */
export function showInEditor(tabs: Tabs, target: string, stays = ""): Tabs {
  const isMoving = stays !== "" && tabs.active > 0;
  const hashes = isMoving ? tabs.hashes.map((each, index) => (index === tabs.active ? stays : each)) : tabs.hashes;
  return { hashes, active: EDITOR_PLACE, editor: target };
}

/** The tabs with the one at `index` shown (WATCH_PLACE for the Watch tab, EDITOR_PLACE for the code editor's). */
export function showTab(tabs: Tabs, index: number): Tabs {
  return index >= EDITOR_PLACE && index < tabs.hashes.length ? { ...tabs, active: index } : tabs;
}

/** The place `step` tabs along from the one shown, round the ends: Home, Watch, the code editor, then the rest. */
export function placeBeside(tabs: Tabs, step: number): number {
  const places = [0, WATCH_PLACE, EDITOR_PLACE, ...tabs.hashes.slice(1).map((_, index) => index + 1)];
  const next = (places.indexOf(tabs.active) + step + places.length) % places.length;
  return places[next] ?? 0;
}

/**
 * The tabs once the address became `hash`: the tab shown, when it shows it already (a duplicate stays shown), else
 * the tab that shows it already, else a new tab (from Home, Watch or the code editor, or when
 * `asNewTab`), else the active tab now showing it. A new tab goes beside its service's other tabs; past MOST_TABS, a
 * tab that `isKept` doesn't hold makes room.
 */
export function afterNavigation(tabs: Tabs, hash: string, asNewTab = false, isKept: IsKept = NOTHING_KEPT): Tabs {
  const target = normalHash(hash);
  if (shownHash(tabs) === target) return tabs;
  if (target === WATCH) return { ...tabs, active: WATCH_PLACE };
  if (isEditorHash(target)) return { ...tabs, active: EDITOR_PLACE, editor: target };
  const already = tabs.hashes.indexOf(target);
  if (already >= 0) return { ...tabs, active: already };
  if (target === HOME) return { ...tabs, active: 0 };
  if (asNewTab || tabs.active <= 0) return withNewTab(tabs, target, isKept);
  const hashes = tabs.hashes.map((each, index) => (index === tabs.active ? target : each));
  return { ...tabs, hashes };
}

/** The runs of tabs of one service, left to right, Home left out. */
export function tabGroups(hashes: string[]): TabGroup[] {
  const groups: TabGroup[] = [];
  hashes.forEach((hash, index) => {
    if (index === 0) return;
    const service = serviceOf(hash);
    const last = groups.at(-1);
    if (last && last.service === service) last.count += 1;
    else groups.push({ service, first: index, count: 1 });
  });
  return groups;
}

/** What the strip draws after Home and Watch: a tab, by its place, or a folded group's label. */
export type StripItem = { kind: "tab"; index: number } | { kind: "folded"; group: TabGroup };

/** The strip's items: every tab, but for a folded group its label and the tab shown when it's one of its own. */
export function stripItems(tabs: Tabs, folded: ReadonlySet<string>): StripItem[] {
  return tabGroups(tabs.hashes).flatMap((group): StripItem[] => {
    const indexes = Array.from({ length: group.count }, (_, offset) => group.first + offset);
    const isFolded = group.count > 1 && folded.has(group.service);
    const shown = isFolded ? indexes.filter((index) => index === tabs.active) : indexes;
    const drawn = shown.map((index): StripItem => ({ kind: "tab", index }));
    return isFolded ? [{ kind: "folded", group }, ...drawn] : drawn;
  });
}

/** The first `room` items, the tab shown always among them (in the last one's place when it's further along). */
export function itemsThatFit(items: StripItem[], active: number, room: number): StripItem[] {
  const fitting = items.slice(0, Math.max(room, 1));
  const isShown = (item: StripItem) => item.kind === "tab" && item.index === active;
  const left = items.slice(fitting.length).find(isShown);
  return left ? [...fitting.slice(0, -1), left] : fitting;
}

/** The addresses with each service's tabs together, in the order the services first come. */
function grouped(hashes: string[]): string[] {
  const order: string[] = [];
  for (const hash of hashes) {
    const service = serviceOf(hash);
    if (!order.includes(service)) order.push(service);
  }
  return order.flatMap((service) => hashes.filter((hash) => serviceOf(hash) === service));
}

/** The tabs as they're kept: every address, the code editor's last when something is open in it. */
export function tabsAsText({ hashes, editor }: Tabs): string {
  return JSON.stringify(editor && editor !== EDITOR ? [...hashes, editor] : hashes);
}

/** Tabs read back from storage, grouped by service (duplicates kept), or just Home when what's there isn't tabs. */
export function tabsFromText(text: string | null): Tabs {
  try {
    const kept: unknown = JSON.parse(text ?? "");
    if (!Array.isArray(kept)) return startingTabs();
    const hashes = kept.filter((each): each is string => typeof each === "string" && each.startsWith("#/"));
    const editor = hashes.findLast(isEditorHash);
    const isPinned = (each: string) => each === HOME || each === WATCH || isEditorHash(each);
    const rest = hashes.filter((each) => !isPinned(each)).slice(0, MOST_TABS - 1);
    return { hashes: [HOME, ...grouped(rest)], active: 0, ...(editor ? { editor } : {}) };
  } catch {
    return startingTabs();
  }
}
