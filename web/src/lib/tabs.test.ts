import { describe, expect, it } from "vitest";
import {
  afterNavigation,
  closeOthers,
  closeService,
  closeTab,
  closeToTheRight,
  closeWhere,
  duplicateTab,
  EDITOR_PLACE,
  HOME,
  itemsThatFit,
  MOST_TABS,
  placeBeside,
  showInEditor,
  shownHash,
  showTab,
  startingTabs,
  stripItems,
  type Tabs,
  tabGroups,
  tabsAsText,
  tabsFromText,
  WATCH,
  WATCH_PLACE,
} from "./tabs";

const FUNCTION = "#/lambda_functions/function_info?name=orders-etl&run=1";
const ERRORS = "#/lambda_functions/errors?name=orders-etl";
const BUCKET = "#/s3/bucket_info?bucket=acme&run=1";
const SUMMARY = "#/s3/summary";
const TABLE = "#/dynamodb/table_info?table=orders&run=1";

describe("afterNavigation", () => {
  it("opens a new tab when leaving Home", () => {
    expect(afterNavigation(startingTabs(), FUNCTION)).toEqual({ hashes: [HOME, FUNCTION], active: 1 });
  });

  it("moves inside the active tab, not into a new one", () => {
    const opened = afterNavigation(startingTabs(), FUNCTION);
    expect(afterNavigation(opened, ERRORS)).toEqual({ hashes: [HOME, ERRORS], active: 1 });
  });

  it("adds a tab when asked to, and switches to a tab that shows the address already", () => {
    const two = afterNavigation(afterNavigation(startingTabs(), FUNCTION), BUCKET, true);
    expect(two).toEqual({ hashes: [HOME, FUNCTION, BUCKET], active: 2 });
    expect(afterNavigation(two, FUNCTION)).toEqual({ hashes: [HOME, FUNCTION, BUCKET], active: 1 });
    expect(afterNavigation(two, "")).toEqual({ hashes: [HOME, FUNCTION, BUCKET], active: 0 });
  });

  it("makes room by closing the oldest tab after Home", () => {
    let tabs = startingTabs();
    for (let index = 1; index <= MOST_TABS; index++) tabs = afterNavigation(tabs, `#/s3/ls?uri=${index}`, true);
    expect(tabs.hashes).toHaveLength(MOST_TABS);
    expect(tabs.hashes[0]).toBe(HOME);
    expect(tabs.hashes[1]).toBe("#/s3/ls?uri=2");
    expect(tabs.active).toBe(MOST_TABS - 1);
  });
});

describe("afterNavigation keeps a service's tabs together", () => {
  it("opens a new tab beside its service's other tabs, not at the end", () => {
    const tabs = { hashes: [HOME, FUNCTION, BUCKET, TABLE], active: 3 };
    expect(afterNavigation(tabs, ERRORS, true)).toEqual({ hashes: [HOME, FUNCTION, ERRORS, BUCKET, TABLE], active: 2 });
    expect(afterNavigation(tabs, SUMMARY, true).hashes).toEqual([HOME, FUNCTION, BUCKET, SUMMARY, TABLE]);
  });

  it("never closes a running or unseen tab, nor the one shown, to make room", () => {
    let tabs = startingTabs();
    for (let index = 1; index < MOST_TABS; index++) tabs = afterNavigation(tabs, `#/s3/ls?uri=${index}`, true);
    const busy = new Set(["#/s3/ls?uri=1", "#/s3/ls?uri=2"]);
    const next = afterNavigation(tabs, SUMMARY, true, (hash) => busy.has(hash));
    expect(next.hashes).toHaveLength(MOST_TABS);
    expect(next.hashes).toContain("#/s3/ls?uri=1");
    expect(next.hashes).toContain("#/s3/ls?uri=2");
    expect(next.hashes).not.toContain("#/s3/ls?uri=3");
  });

  it("goes past the limit rather than close a tab that's kept", () => {
    let tabs = startingTabs();
    for (let index = 1; index < MOST_TABS; index++) tabs = afterNavigation(tabs, `#/s3/ls?uri=${index}`, true);
    expect(afterNavigation(tabs, SUMMARY, true, () => true).hashes).toHaveLength(MOST_TABS + 1);
  });
});

describe("closing tabs together", () => {
  const five = { hashes: [HOME, FUNCTION, ERRORS, BUCKET, TABLE], active: 3 };

  it("closes the others, or those to the right, and shows the tab it was asked about", () => {
    expect(closeOthers(five, 2)).toEqual({ hashes: [HOME, ERRORS], active: 1 });
    expect(closeToTheRight(five, 2)).toEqual({ hashes: [HOME, FUNCTION, ERRORS], active: 2 });
  });

  it("closes a service's tabs, keeping the one shown when it isn't one of them", () => {
    expect(closeService(five, "lambda_functions")).toEqual({ hashes: [HOME, BUCKET, TABLE], active: 1 });
  });

  it("shows the next tab left open when the shown one closes", () => {
    expect(closeService(five, "s3")).toEqual({ hashes: [HOME, FUNCTION, ERRORS, TABLE], active: 3 });
    expect(closeWhere(five, (hash) => hash !== FUNCTION)).toEqual({ hashes: [HOME, FUNCTION], active: 1 });
  });

  it("falls back to Home when every tab closes, and never closes Home", () => {
    expect(closeWhere(five, () => true)).toEqual(startingTabs());
  });
});

describe("tabGroups", () => {
  it("lists each run of a service's tabs, Home left out", () => {
    expect(tabGroups([HOME, FUNCTION, ERRORS, BUCKET])).toEqual([
      { service: "lambda_functions", first: 1, count: 2 },
      { service: "s3", first: 3, count: 1 },
    ]);
    expect(tabGroups([HOME])).toEqual([]);
  });
});

describe("closeTab", () => {
  const three = { hashes: [HOME, FUNCTION, BUCKET], active: 1 };

  it("shows the next tab when the open one closes, else the one before", () => {
    expect(closeTab(three, 1)).toEqual({ hashes: [HOME, BUCKET], active: 1 });
    expect(closeTab({ ...three, active: 2 }, 2)).toEqual({ hashes: [HOME, FUNCTION], active: 1 });
  });

  it("keeps the open tab open when another closes, and never closes Home", () => {
    expect(closeTab({ ...three, active: 2 }, 1)).toEqual({ hashes: [HOME, BUCKET], active: 1 });
    expect(closeTab(three, 0)).toBe(three);
  });
});

describe("duplicateTab", () => {
  const three: Tabs = { hashes: [HOME, FUNCTION, BUCKET], active: 2 };

  it("puts a copy right after the tab and shows it", () => {
    expect(duplicateTab(three, 1)).toEqual({ hashes: [HOME, FUNCTION, FUNCTION, BUCKET], active: 2 });
  });

  it("never duplicates Home or a tab that isn't there", () => {
    expect(duplicateTab(three, 0)).toBe(three);
    expect(duplicateTab(three, 9)).toBe(three);
  });

  it("makes room past the most tabs, never by closing the tab duplicated", () => {
    const many = Array.from({ length: MOST_TABS - 1 }, (_, index) => `#/s3/ls?uri=${index}`);
    const full: Tabs = { hashes: [HOME, ...many], active: 0 };
    const last = full.hashes.length - 1;
    const next = duplicateTab(full, last);
    expect(next.hashes).toHaveLength(MOST_TABS);
    expect(next.hashes.slice(-2)).toEqual([full.hashes[last], full.hashes[last]]);
    expect(next.active).toBe(MOST_TABS - 1);
  });

  it("keeps the copy shown when its address comes back, and closes copies by place", () => {
    const twice = duplicateTab(three, 1);
    expect(afterNavigation(twice, FUNCTION)).toBe(twice);
    expect(showTab(twice, 1).active).toBe(1);
    expect(closeTab(twice, 2)).toEqual({ hashes: [HOME, FUNCTION, BUCKET], active: 2 });
    expect(closeTab({ ...twice, active: 3 }, 1)).toEqual({ hashes: [HOME, FUNCTION, BUCKET], active: 2 });
  });
});

describe("tabsFromText", () => {
  it("puts kept tabs back together by service", () => {
    const kept = JSON.stringify([FUNCTION, BUCKET, ERRORS]);
    expect(tabsFromText(kept).hashes).toEqual([HOME, FUNCTION, ERRORS, BUCKET]);
  });

  it("reads kept tabs back, Home first, duplicates kept and strangers left out", () => {
    const kept = JSON.stringify([FUNCTION, HOME, FUNCTION, 42, "javascript:alert(1)", BUCKET]);
    expect(tabsFromText(kept)).toEqual({ hashes: [HOME, FUNCTION, FUNCTION, BUCKET], active: 0 });
  });

  it("starts with Home alone from nothing or from rubbish", () => {
    expect(tabsFromText(null)).toEqual(startingTabs());
    expect(tabsFromText("{not json")).toEqual(startingTabs());
    expect(tabsFromText('{"a": 1}')).toEqual(startingTabs());
  });
});

describe("the Watch tab, pinned beside Home", () => {
  const open = { hashes: [HOME, "#/s3/ls", "#/s3/browse"], active: 1 };
  const watching = { ...open, active: WATCH_PLACE };

  it("is shown without taking a tab, and leaving it opens one", () => {
    expect(afterNavigation(open, WATCH)).toEqual(watching);
    expect(shownHash(watching)).toBe(WATCH);
    expect(afterNavigation(watching, WATCH)).toBe(watching);
    expect(afterNavigation(watching, "#/s3/ls").active).toBe(1);
    expect(afterNavigation(watching, "#/messaging/queue_info").hashes).toHaveLength(4);
    expect(afterNavigation(watching, HOME).active).toBe(0);
  });

  it("stays shown while other tabs close, and is never kept as one of them", () => {
    expect(closeTab(watching, 1)).toEqual({ hashes: [HOME, "#/s3/browse"], active: WATCH_PLACE });
    expect(closeWhere(watching, () => true)).toEqual({ hashes: [HOME], active: WATCH_PLACE });
    expect(tabsFromText(JSON.stringify([HOME, WATCH, "#/s3/ls"])).hashes).toEqual([HOME, "#/s3/ls"]);
  });

  it("comes between Home and the code editor when stepping along the tabs", () => {
    expect(placeBeside({ ...open, active: 0 }, 1)).toBe(WATCH_PLACE);
    expect(placeBeside(watching, 1)).toBe(EDITOR_PLACE);
    expect(placeBeside(open, -1)).toBe(EDITOR_PLACE);
    expect(placeBeside({ ...open, active: 2 }, 1)).toBe(0);
  });
});

describe("stripItems and itemsThatFit", () => {
  const tabs: Tabs = { hashes: [HOME, FUNCTION, ERRORS, BUCKET, SUMMARY, TABLE], active: 5 };
  const places = (items: ReturnType<typeof stripItems>) =>
    items.map((item) => (item.kind === "tab" ? item.index : item.group.service));

  it("draws every tab, and a folded group as its label", () => {
    expect(places(stripItems(tabs, new Set()))).toEqual([1, 2, 3, 4, 5]);
    expect(places(stripItems(tabs, new Set(["s3"])))).toEqual([1, 2, "s3", 5]);
    expect(places(stripItems({ ...tabs, active: 4 }, new Set(["s3"])))).toEqual([1, 2, "s3", 4, 5]);
  });

  it("draws a service's only tab even when its group was folded", () => {
    expect(places(stripItems(tabs, new Set(["dynamodb"])))).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps the tab shown among the ones that fit", () => {
    const items = stripItems(tabs, new Set());
    expect(places(itemsThatFit(items, 5, 3))).toEqual([1, 2, 5]);
    expect(places(itemsThatFit(items, 2, 3))).toEqual([1, 2, 3]);
    expect(places(itemsThatFit(items, 5, 0))).toEqual([5]);
    expect(places(itemsThatFit(items, 5, 9))).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("the code editor's tab", () => {
  const editor = "#/editor?with=churn";
  const page = "#/lambda_functions/@function/churn?tab=code&editor=1";
  const left = "#/lambda_functions/@function/churn?tab=code";

  it("shows what moved there, the tab it came from going back to its page", () => {
    const tabs = { hashes: [HOME, page], active: 1 };
    expect(showInEditor(tabs, editor, left)).toEqual({ hashes: [HOME, left], active: EDITOR_PLACE, editor });
    expect(showInEditor(startingTabs(), editor)).toEqual({ hashes: [HOME], active: EDITOR_PLACE, editor });
  });

  it("is pinned: its address is no tab's, and it keeps it while others are shown", () => {
    const opened = afterNavigation({ hashes: [HOME, BUCKET], active: 1 }, editor);
    expect(opened).toEqual({ hashes: [HOME, BUCKET], active: EDITOR_PLACE, editor });
    expect(shownHash(opened)).toBe(editor);
    const away = afterNavigation(opened, FUNCTION);
    expect(away).toEqual({ hashes: [HOME, BUCKET, FUNCTION], active: 2, editor });
    expect(shownHash(showTab(away, EDITOR_PLACE))).toBe(editor);
    expect(closeTab(away, 2).editor).toBe(editor);
    expect(closeTab(opened, EDITOR_PLACE)).toEqual(opened);
  });

  it("comes back with what was open in it", () => {
    const tabs = { hashes: [HOME, BUCKET], active: 1, editor };
    expect(tabsFromText(tabsAsText(tabs))).toEqual({ hashes: [HOME, BUCKET], active: 0, editor });
    expect(tabsFromText(tabsAsText({ hashes: [HOME], active: 0 }))).toEqual({ hashes: [HOME], active: 0 });
  });
});
