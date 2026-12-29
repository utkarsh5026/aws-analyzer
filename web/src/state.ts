/**
 * What the whole page shares: the catalog once it's loaded, where the page is (the hash), the tabs, the theme and colour scheme,
 * whether the finder is open, the reports already run (by the hash that shows them, so back and forward don't run
 * them again) and the services' resources already read (so searching a service again, or Ctrl K, asks nothing).
 * The tabs, the theme and colour scheme, whether the mascot is shown, the service last searched, whether the side list is folded and which edge it sits at, whether the
 * Ask drawer is open (and how wide it was dragged), whether what's opened while it runs is followed, and the version whose news was last looked at, are kept in the browser, so they come back on reload; what each
 * service's check found is kept here and by the server, which hands it back after a reload.
 */

import { signal } from "@preact/signals";
import type { AgentPageInfo } from "./api/agent";
import { VERSION } from "./api/client";
import type { Attention, Catalog, Report, ResourceIndex, SignIn } from "./api/types";
import { AGENT_PAGE } from "./lib/agent";
import { askWidthFrom } from "./lib/askWidth";
import { type ChatLook, chatLookFrom } from "./lib/codeChat";
import { type CodeLook, codeLookFrom } from "./lib/codeLook";
import { joinWorkspace, workspaceRoute } from "./lib/codeWorkspace";
import { idsFromText, withLetGo } from "./lib/follows";
import { mascotShownFrom } from "./lib/nim";
import { designsFrom, type PageDesign, withDesign } from "./lib/pageDesign";
import { parseRoute } from "./lib/route";
import { schemeFrom } from "./lib/scheme";
import { otherPlace, type SidePlace, sidePlaceFrom } from "./lib/sidePlace";
import {
  afterNavigation,
  duplicateTab,
  EDITOR_PLACE,
  editorHash,
  type IsKept,
  normalHash,
  showInEditor,
  shownHash,
  showTab,
  type Tabs,
  tabsAsText,
  tabsFromText,
} from "./lib/tabs";
import { resolveTheme, type Theme, type ThemeChoice, themeChoiceFrom } from "./lib/theme";
import { type Update, updateFrom } from "./lib/whatsNew";

const TABS_KEY = "aa-tabs";
const THEME_KEY = "aa-theme";
const SCHEME_KEY = "aa-scheme";
const MASCOT_KEY = "aa-mascot";
const SEARCH_KEY = "aa-search-service";
const SIDE_KEY = "aa-side";
const SIDE_PLACE_KEY = "aa-side-place";
const ASK_KEY = "aa-ask";
const FOLDER_INFO_KEY = "aa-s3-info";
const ASK_WIDTH_KEY = "aa-ask-width";
const CODE_CHAT_KEY = "aa-code-chat";
const CODE_LOOK_KEY = "aa-code-look";
const PAGE_DESIGN_KEY = "aa-page-design";
const VERSION_KEY = "aa-version-seen";
const TELLS_KEY = "aa-tells-what-i-open";
const LET_GO_KEY = "aa-let-go";
/** What the page keeps as soon as it's used, whichever version it was: any of them says someone was here before. */
const USED_KEYS = [TABS_KEY, THEME_KEY, SCHEME_KEY, MASCOT_KEY, SEARCH_KEY, SIDE_KEY, SIDE_PLACE_KEY, ASK_KEY];

function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export const catalog = signal<Catalog | null>(null);
export const loadError = signal("");
/** How the server stands with AWS, null until it's been asked. */
export const signIn = signal<SignIn | null>(null);
export const hash = signal(normalHash(location.hash));
export const finderOpen = signal(false);
export const tabs = signal<Tabs>(afterNavigation(tabsFromText(kept(TABS_KEY)), hash.value));
/** Whether something still running when it's opened is followed by itself, so its end is told. */
export const tellsWhatIOpen = signal(kept(TELLS_KEY) !== "off");
/** The IDs of what the reader said not to tell, so that opening it again doesn't follow it. */
export const letGo = signal(idsFromText(kept(LET_GO_KEY)));
export const themeChoice = signal<ThemeChoice>(themeChoiceFrom(kept(THEME_KEY)));
export const scheme = signal(schemeFrom(kept(SCHEME_KEY)));
/** Whether Nim, the mascot, is drawn; plain icons take its place when it isn't. */
export const mascotShown = signal(mascotShownFrom(kept(MASCOT_KEY)));
/** What the mascot's switch says: ahead of `mascotShown` while Nim is still on its way back. */
export const mascotWanted = signal(mascotShown.value);
/** Nim going home or coming back, while it plays (ui/nim/home/HomeShow.tsx); each showing has a number of its own. */
export const homeShow = signal<{ number: number; isArriving: boolean } | null>(null);
export const searchService = signal(kept(SEARCH_KEY) ?? "lambda_functions");
/** Where the services' side starts folded when nobody has chosen: a phone's width, where it would fill the screen. */
const NARROW_SCREEN = "(max-width: 820px)";

function startsFolded(choice: string | null): boolean {
  if (choice) return choice === "folded";
  return typeof matchMedia === "function" && matchMedia(NARROW_SCREEN).matches;
}

export const sideFolded = signal(startsFolded(kept(SIDE_KEY)));

/** Which edge of the page the services' side sits at. */
export const sidePlace = signal<SidePlace>(sidePlaceFrom(kept(SIDE_PLACE_KEY)));

const hasUsedPage = USED_KEYS.some((key) => kept(key) !== null);

/** The upgrade to tell about, until it's been looked at. */
export const update = signal<Update | null>(updateFrom(kept(VERSION_KEY), VERSION, hasUsedPage));

/** Remembers that this version's news was looked at or closed, so only the next upgrade is told. */
export function sawUpdate() {
  update.value = null;
  keep(VERSION_KEY, VERSION);
}

if (!update.value && kept(VERSION_KEY) === null) sawUpdate();

/** Whether the Ask drawer is open beside a thing's page (kept, so it stays open from one page to the next). */
export const askOpen = signal(kept(ASK_KEY) === "open");

/** Opens the Ask drawer, or closes it, and remembers which. */
export function toggleAsk(open = !askOpen.value) {
  askOpen.value = open;
  keep(ASK_KEY, open ? "open" : "shut");
}

/** A question handed to the Ask drawer from the page, asked in a session of its own once the drawer is up. */
export const handedToAgent = signal("");

/** Opens the Ask drawer and asks `question` there, with what the page shows. */
export function askAgent(question: string) {
  handedToAgent.value = question;
  toggleAsk(true);
}

/** The styles picked for the agent's pages, and the one new pages start with (kept). */
export const pageDesigns = signal(designsFrom(kept(PAGE_DESIGN_KEY)));

/** Draws a page in another design, and remembers it for the page and for new ones. */
export function pickDesign(page: AgentPageInfo, design: PageDesign) {
  pageDesigns.value = withDesign(pageDesigns.value, page, design);
  keep(PAGE_DESIGN_KEY, JSON.stringify(pageDesigns.value));
}

/** Whether the S3 browser shows the open folder's panel beside its list (kept; shut until it's asked for). */
export const folderInfoShown = signal(kept(FOLDER_INFO_KEY) === "shown");

/** Shows the open folder's panel, or puts it away, and remembers which. */
export function toggleFolderInfo() {
  folderInfoShown.value = !folderInfoShown.value;
  keep(FOLDER_INFO_KEY, folderInfoShown.value ? "shown" : "hidden");
}

/** How wide the Ask drawer was dragged, in pixels; null for its default width (kept, like whether it's open). */
export const askWidth = signal<number | null>(askWidthFrom(kept(ASK_WIDTH_KEY)));

/** Sets the Ask drawer's width (null puts the default back) and remembers it. */
export function setAskWidth(width: number | null) {
  askWidth.value = width;
  keep(ASK_WIDTH_KEY, width === null ? "" : String(width));
}

/** Where the code editor's chat is, how wide and how big its text (kept). */
export const codeChat = signal<ChatLook>(chatLookFrom(kept(CODE_CHAT_KEY)));

/** Changes some of the editor's chat's look and remembers it. */
export function setCodeChat(changed: Partial<ChatLook>) {
  codeChat.value = { ...codeChat.value, ...changed };
  keep(CODE_CHAT_KEY, JSON.stringify(codeChat.value));
}

/** The code editor's theme, text size and side (kept). */
export const codeLook = signal<CodeLook>(codeLookFrom(kept(CODE_LOOK_KEY)));

/** A theme shown while it's only pointed at in the editor's command list, '' for none. */
export const themePreview = signal("");

/** Changes some of the code editor's look and remembers it. */
export function setCodeLook(changed: Partial<CodeLook>) {
  codeLook.value = { ...codeLook.value, ...changed };
  keep(CODE_LOOK_KEY, JSON.stringify(codeLook.value));
}

/** The services' resources already read, by service key. */
export const indexes = signal<Map<string, ResourceIndex>>(new Map());

/** What each service's check found, by service key. */
export const attentions = signal<Map<string, Attention>>(new Map());

/** The route the hash names. */
export function currentRoute() {
  return parseRoute(hash.value);
}

/** Reports by the hash that shows them. */
export const reports = new Map<string, Report>();

/**
 * A call run from a report's next step starts its job, then moves to its command's address: `handedOver` names the
 * job that address's page picks up, so it shows that job rather than starting another.
 */
export const runs = { handedOver: { target: "", id: "" } };

/** The services whose group of tabs is folded to its chip. */
export const foldedGroups = signal<Set<string>>(new Set());

/** How many tabs (or folded groups) the row has no room for, so the list at its end says so. */
export const tabsLeftOut = signal(0);

let nextIsNewTab = false;
/** The addresses changeTabs() set, oldest first, whose hashchange hasn't come yet: the tabs already show them. */
const addressesSet: string[] = [];
let isTabKept: IsKept = () => false;

/** Says which tabs must stay open when room is made for a new one (tabActivity.ts: running, or not looked at). */
export function keepTabsWhen(isKept: IsKept) {
  isTabKept = isKept;
}

function setTabs(next: Tabs) {
  tabs.value = next;
  keep(TABS_KEY, tabsAsText(next));
}

/** Opens an address in a tab of its own. */
export function openInNewTab(target: string) {
  if (normalHash(target) === hash.value) return;
  nextIsNewTab = true;
  location.hash = target;
}

/**
 * Opens an address of the agent's (a command to run) in the agent's tab when one is open, so commands run from a
 * page join one conversation rather than open a tab each; else in a new tab.
 */
export function openAgent(target: string) {
  const at = tabs.value.hashes.findIndex((each) => parseRoute(each).service === AGENT_PAGE);
  if (at < 0) {
    openInNewTab(target);
    return;
  }
  changeTabs((now) => showTab(now, at));
  location.hash = target;
}

/** What's open in the code editor, as its address's options; {} when nothing is. */
export function openedInEditor(): Record<string, string> {
  return parseRoute(editorHash(tabs.value)).args;
}

/** Shows the code editor with what's open in it. */
export function showCodeEditor() {
  switchToTab(EDITOR_PLACE);
}

/**
 * Opens functions, a state machine's definition or S3 files in the code editor, beside what it has. With `stays`, they
 * come from the tab shown, which goes to that address instead, in the browser's history too.
 */
export function openInCodeEditor(incoming: Record<string, string>, stays = "") {
  const target = workspaceRoute(joinWorkspace(openedInEditor(), incoming));
  if (stays) history.replaceState(null, "", stays);
  changeTabs((now) => showInEditor(now, target, stays));
}

const EDITOR_FILES_KEY = "aa-editor-files";

/** The files the code editor had as tabs, by lib/codeWorkspace.ts's keys. */
export function editorFiles(): string[] {
  const files = (kept(EDITOR_FILES_KEY) ?? "").split("\n");
  return files.filter(Boolean);
}

export function keepEditorFiles(files: string[]) {
  keep(EDITOR_FILES_KEY, files.join("\n"));
}

/** Puts the tabs as `change` makes them (closing one, others, a service's...), showing the tab it leaves open. */
export function changeTabs(change: (tabs: Tabs) => Tabs) {
  const next = change(tabs.value);
  setTabs(next);
  const shown = shownHash(next);
  if (shown === normalHash(location.hash)) return;
  location.hash = shown;
  addressesSet.push(normalHash(location.hash));
}

/** Shows the tab at `index`, by its place, so of two tabs showing one address the one picked is shown. */
export function switchToTab(index: number) {
  changeTabs((now) => showTab(now, index));
}

/** Opens a second tab showing the address of the one at `index`, right after it. */
export function duplicateTabAt(index: number) {
  changeTabs((now) => duplicateTab(now, index, isTabKept));
}

/** Folds a service's group of tabs to its chip, or opens it again. */
export function toggleGroup(service: string) {
  const next = new Set(foldedGroups.value);
  if (!next.delete(service)) next.add(service);
  foldedGroups.value = next;
}

/** Keeps the theme chosen and puts it on the page, where the reports' stylesheets read it too. */
export function chooseTheme(choice: ThemeChoice) {
  themeChoice.value = choice;
  keep(THEME_KEY, choice);
  applyTheme();
}

/** Keeps the colour scheme chosen and puts it on the page. */
export function chooseScheme(key: string) {
  scheme.value = schemeFrom(key);
  keep(SCHEME_KEY, scheme.value);
  applyTheme();
}

let showsPlayed = 0;

/** Ends Nim's going or coming, where it would have ended: Nim on the page, or plain icons. */
export function endHomeShow() {
  mascotShown.value = mascotWanted.value;
  homeShow.value = null;
}

/**
 * Shows Nim, the mascot, or puts plain icons in its place, and remembers which. With `isPlayed`, Nim is seen going
 * home or coming back, and the show changes `mascotShown` when it gets there; a show still playing is cut short.
 */
export function showMascot(isShown: boolean, isPlayed: boolean) {
  endHomeShow();
  mascotWanted.value = isShown;
  keep(MASCOT_KEY, isShown ? "on" : "off");
  if (!isPlayed) {
    endHomeShow();
    return;
  }
  showsPlayed += 1;
  homeShow.value = { number: showsPlayed, isArriving: isShown };
}

/** Folds the services' list to a rail of icons, or opens it again, and remembers which. */
export function toggleSide() {
  sideFolded.value = !sideFolded.value;
  keep(SIDE_KEY, sideFolded.value ? "folded" : "open");
}

/** Moves the services' side to the page's other edge, and remembers which. */
export function moveSide() {
  sidePlace.value = otherPlace(sidePlace.value);
  keep(SIDE_PLACE_KEY, sidePlace.value);
}

/** Opens the services' side if it's folded, as a click on a service's icon in the rail does. */
export function openSide() {
  if (!sideFolded.value) return;
  sideFolded.value = false;
  keep(SIDE_KEY, "open");
}

/** Remembers the service the search box is on. */
export function chooseSearchService(key: string) {
  searchService.value = key;
  keep(SEARCH_KEY, key);
}

/** Keeps a service's resources once read. */
export function keepIndex(index: ResourceIndex) {
  const next = new Map(indexes.value);
  next.set(index.service, index);
  indexes.value = next;
}

/** Keeps what a service's check found; one already kept is replaced only by a newer check. */
export function keepAttention(attention: Attention) {
  const earlier = attentions.value.get(attention.service);
  if (earlier && Date.parse(earlier.checked_at) > Date.parse(attention.checked_at)) return;
  const next = new Map(attentions.value);
  next.set(attention.service, attention);
  attentions.value = next;
}

const systemDark = matchMedia("(prefers-color-scheme: dark)");

/** Light or dark, as the page is drawn now: the code editor's VS Code theme goes by it. */
export const pageTheme = signal<Theme>(resolveTheme(themeChoice.peek(), systemDark.matches));

/**
 * Puts the theme and the colour scheme on <html> (the page's own colours) and the theme on <body> the way JupyterLab
 * does (the reports').
 */
export function applyTheme() {
  const theme = resolveTheme(themeChoice.value, systemDark.matches);
  pageTheme.value = theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.scheme = scheme.value;
  document.body.dataset.jpThemeLight = theme === "dark" ? "false" : "true";
}

systemDark.addEventListener("change", applyTheme);

/**
 * Each change of address is read from its own event, so two in quick succession each land in the right tab. One that
 * changeTabs() made leaves the tabs alone: its event comes late, when the tab it shows may be closed already.
 */
addEventListener("hashchange", (event) => {
  hash.value = normalHash(new URL(event.newURL).hash);
  if (addressesSet[0] === hash.value) {
    addressesSet.shift();
    return;
  }
  setTabs(afterNavigation(tabs.value, hash.value, nextIsNewTab, isTabKept));
  nextIsNewTab = false;
});

/** Turns following what's opened on or off, for good. */
export function tellWhatIOpen(isOn: boolean) {
  tellsWhatIOpen.value = isOn;
  keep(TELLS_KEY, isOn ? "on" : "off");
}

/** Remembers that this one isn't to be told, or that it is after all. */
export function rememberLetGo(id: string, isLetGo: boolean) {
  letGo.value = withLetGo(letGo.value, id, isLetGo);
  keep(LET_GO_KEY, JSON.stringify(letGo.value));
}
