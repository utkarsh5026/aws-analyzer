/** A menu's options as plain data: grouped, narrowed by what's typed in a long one, and where its box opens. */

/** One line of a menu: what it picks, in words, and what tells it apart from the others. */
export interface MenuOption {
  value: string;
  words: string;
  /** A few characters at its right end: a sign, a count, an amount ('' for none). */
  sign: string;
  /** A line under it that says more. */
  note?: string;
  /** Whether its words are a name or an ID, shown as code. */
  isName?: boolean;
  /** What the button says once it's picked, when the words are too long for it. */
  short?: string;
}

export interface MenuGroup {
  /** What its options share; '' for a group set apart by a line alone. */
  title: string;
  options: MenuOption[];
}

/** An option that needs only its words. */
export function plainOption(value: string, words = value, sign = ""): MenuOption {
  return { value, words, sign };
}

/** Options that need no heading, as the one group of a menu. */
export function oneGroup(options: MenuOption[]): MenuGroup[] {
  return [{ title: "", options }];
}

/** Groups with `value` among them: one picked by the address but not listed any more is added in a group of its own. */
export function withPicked(groups: MenuGroup[], value: string): MenuGroup[] {
  const isListed = groups.some((group) => group.options.some((option) => option.value === value));
  return isListed || !value ? groups : [...groups, ...oneGroup([{ ...plainOption(value), isName: true }])];
}

/** With this many options a menu has a search box. */
const FEWEST_TO_SEARCH = 12;

export function needsSearch(groups: MenuGroup[]): boolean {
  return groups.reduce((total, group) => total + group.options.length, 0) >= FEWEST_TO_SEARCH;
}

/** The groups with only the options that hold every word typed, in any case; a group left empty goes. */
export function groupsFound(groups: MenuGroup[], typed: string): MenuGroup[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  const holds = (option: MenuOption) => {
    const text = `${option.words} ${option.note ?? ""} ${option.sign}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  return groups
    .map((group) => ({ ...group, options: group.options.filter(holds) }))
    .filter((group) => group.options.length);
}

export interface Sides {
  left: number;
  top: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

const GAP = 6;
const EDGE = 8;

/**
 * Where a menu's box goes in the window: under its button, or above it when there's more room there, never past an edge,
 * and no taller than the room it has.
 */
export function menuPlace(button: Sides, box: Size, view: Size): { left: number; top: number; height: number } {
  const below = view.height - button.bottom - GAP - EDGE;
  const above = button.top - GAP - EDGE;
  const opensUp = box.height > below && above > below;
  const height = Math.min(box.height, Math.max(0, opensUp ? above : below));
  const left = Math.max(EDGE, Math.min(button.left, view.width - box.width - EDGE));
  return { left, top: opensUp ? button.top - GAP - height : button.bottom + GAP, height };
}
