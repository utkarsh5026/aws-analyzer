/**
 * The frame of a page that lists a service's things with their numbers over some days (functions, tables, VPCs, ...):
 * every part of it can ask which days those are (useListDays), and a link to one of the things opens its page on the
 * same days (useInWindow), so picking a week in the list and opening a line shows that week.
 */

import { type ComponentChildren, createContext } from "preact";
import { useContext } from "preact/hooks";
import { type DayLimits, type DayWindow, dayArgs, inWindow, shortDays } from "../lib/dayWindow";
import { FL } from "./listLook";

interface ListTime {
  days: DayWindow;
  /** The days as an address writes them, nothing for the usual ones. */
  args: Record<string, string>;
}

const ListTimeContext = createContext<ListTime>({ days: { days: 1 }, args: {} });

export interface ListFrameProps {
  days: DayWindow;
  limits: DayLimits;
  children: ComponentChildren;
}

export function ListFrame({ days, limits, children }: ListFrameProps) {
  return (
    <ListTimeContext.Provider value={{ days, args: dayArgs(days, limits.usualDays) }}>
      <div class={FL}>{children}</div>
    </ListTimeContext.Provider>
  );
}

/** The days the list's numbers cover. */
export function useListDays(): DayWindow {
  return useContext(ListTimeContext).days;
}

/** Turns a link to a thing's page into one that opens it on the list's days. */
export function useInWindow(): (href: string) => string {
  const { args } = useContext(ListTimeContext);
  return (href) => inWindow(href, args);
}

/** Names the days in the heading of the column `dated`, the one its numbers are in: 'Calls · 7 days'. */
export function useColumnLabel(dated: string, words = shortDays): (column: string, label: string) => string {
  const days = useListDays();
  return (column, label) => (column === dated ? `${label} · ${words(days)}` : label);
}
