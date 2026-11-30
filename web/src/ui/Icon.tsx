/**
 * A Lucide line drawing beside a button's or link's words (Run, Read again, Download, Close...), in the text's colour,
 * hidden from screen readers since the words say it. `alone` is for a button that is only its icon: it keeps no gap
 * after it, and the button carries the words as its `aria-label` or `title`.
 */

import type { LucideIcon } from "lucide-preact";

const ICON_SIZE = 15;
const LINE_WIDTH = 2;

export function Icon({
  of: Drawing,
  alone = false,
  size = ICON_SIZE,
}: {
  of: LucideIcon;
  alone?: boolean;
  size?: number;
}) {
  const className = alone ? "aa-icon aa-icon-alone" : "aa-icon";
  return <Drawing class={className} size={size} strokeWidth={LINE_WIDTH} aria-hidden="true" />;
}
