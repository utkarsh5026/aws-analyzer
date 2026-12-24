/** What the looks drawn from the folder's listing say about it: what was read, and that it stopped before the end. */

import type { SpacePage } from "../../../api/s3space";
import { B_NOTE, GHOST } from "../../look";
import { whole } from "../../overview/Parts";

export const LISTED_ONLY = "names, sizes and dates only";
export const STOP_LABEL = "Stop, and show what's counted";
const NOTE = `${B_NOTE} tw:flex tw:flex-wrap tw:items-center tw:gap-2.5`;

export function PartlyRead({ space, onAll }: { space: SpacePage; onAll: () => void }) {
  if (space.is_whole) return null;
  const why = space.is_stopped ? "You stopped it" : "It stopped at its first limit";
  return (
    <p class={`${NOTE} aa-b-warn`} role="status">
      {`${why} after ${whole(space.files)} files: the numbers cover only those, from different parts of the folder.`}
      <button type="button" class={GHOST} onClick={onAll}>
        Read every file
      </button>
    </p>
  );
}
