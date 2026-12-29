/**
 * The button for what's needed now and then: three dots that open a menu (TabMenu) under it, so the actions used all the
 * time stand alone beside it.
 */

import { Ellipsis } from "lucide-preact";
import { Icon } from "./Icon";
import { GHOST } from "./look";
import { type MenuItem, openMenu } from "./TabMenu";

const GAP = 4;

export function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const open = (event: MouseEvent) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    openMenu({ x: box.left, y: box.bottom + GAP }, items, label);
  };
  return (
    <button
      type="button"
      class={`${GHOST} aa-more`}
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      onClick={open}
    >
      <Icon of={Ellipsis} alone />
    </button>
  );
}
