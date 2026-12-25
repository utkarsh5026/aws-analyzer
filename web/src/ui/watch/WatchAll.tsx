/**
 * "Watch all of it": puts a thing and everything it calls on the wall with one click, to be saved there as a set.
 */

import { Eye } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Watchable } from "../../lib/watch";
import { wall, watchAll, watchedAs } from "../../watch";
import { Icon } from "../Icon";
import { GHOST } from "../look";

const ON = "tw:text-ok! tw:[border-color:color-mix(in_srgb,var(--ok)_45%,var(--line))]!";

/** The button; nothing when there's nothing but the thing itself. */
export function WatchAllButton({ things }: { things: Watchable[] }) {
  const [isSending, setSending] = useState(false);
  if (!wall.value || things.length < 2) return null;
  const missing = things.filter((thing) => !watchedAs(thing));
  const room = wall.value.most - wall.value.tiles.length;
  const isTooMany = missing.length > room;
  const watch = async () => {
    setSending(true);
    await watchAll(missing);
    setSending(false);
  };
  if (!missing.length) {
    return (
      <a class={`${GHOST} aa-watch-all ${ON} tw:no-underline`} href="#/watch">
        <Icon of={Eye} size={14} />
        {`Watching all ${things.length}`}
      </a>
    );
  }
  return (
    <button
      type="button"
      class={`${GHOST} aa-watch-all`}
      disabled={isSending || isTooMany}
      title={
        isTooMany
          ? `The Watch tab has room for ${room} more: stop watching something first`
          : `Puts ${missing.map((thing) => thing.name).join(", ")} on the Watch tab`
      }
      onClick={watch}
    >
      <Icon of={Eye} size={14} />
      {isSending ? "Adding them…" : `Watch it and what it calls (${things.length})`}
    </button>
  );
}
