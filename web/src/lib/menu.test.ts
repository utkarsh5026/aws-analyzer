import { describe, expect, it } from "vitest";
import { groupsFound, menuPlace, needsSearch, oneGroup, plainOption, withPicked } from "./menu";

const GROUPS = [
  { title: "Aliases", options: [{ ...plainOption("live"), note: "version 7" }] },
  { title: "Versions", options: [plainOption("7", "Version 7", "2d ago"), plainOption("6", "Version 6")] },
];
const VIEW = { width: 1000, height: 800 };
const BOX = { width: 300, height: 400 };

describe("a menu's options", () => {
  it("are found by every word typed, notes and signs too, and empty groups go", () => {
    expect(groupsFound(GROUPS, "")).toBe(GROUPS);
    expect(groupsFound(GROUPS, "VERSION 7").map((group) => group.title)).toEqual(["Aliases", "Versions"]);
    expect(groupsFound(GROUPS, "2d ago")[0]?.options.map((each) => each.value)).toEqual(["7"]);
    expect(groupsFound(GROUPS, "nothing")).toEqual([]);
  });

  it("get a search box once there are many", () => {
    expect(needsSearch(GROUPS)).toBe(false);
    expect(needsSearch(oneGroup(Array.from({ length: 12 }, (_, at) => plainOption(String(at)))))).toBe(true);
  });

  it("keep a value the list left out", () => {
    expect(withPicked(GROUPS, "7")).toBe(GROUPS);
    expect(withPicked(GROUPS, "")).toBe(GROUPS);
    expect(withPicked(GROUPS, "3").at(-1)?.options[0]?.value).toBe("3");
  });
});

describe("a menu's place", () => {
  it("is under its button", () => {
    expect(menuPlace({ left: 100, top: 60, bottom: 94 }, BOX, VIEW)).toEqual({ left: 100, top: 100, height: 400 });
  });

  it("stays inside the window's edges", () => {
    expect(menuPlace({ left: 900, top: 60, bottom: 94 }, BOX, VIEW).left).toBe(692);
    expect(menuPlace({ left: -20, top: 60, bottom: 94 }, BOX, VIEW).left).toBe(8);
  });

  it("is above the button when there's more room, and never taller than its room", () => {
    expect(menuPlace({ left: 100, top: 700, bottom: 734 }, BOX, VIEW)).toEqual({ left: 100, top: 294, height: 400 });
    expect(menuPlace({ left: 100, top: 300, bottom: 334 }, { width: 300, height: 900 }, VIEW).height).toBe(452);
  });
});
