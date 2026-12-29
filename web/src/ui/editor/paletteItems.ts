/**
 * What the editor's box lists and is given (CodePalette.tsx draws it; foundThings.tsx finds what isn't open yet).
 */

import type { LucideIcon } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { OpenFunction } from "../lambda/useEditorPanes";

/** What the box's text starts with for a command, and for something to open. */
export const COMMAND_MARK = ">";
export const THING_MARK = "+";
/** And for a line of the file in front. */
export const LINE_MARK = ":";

/** Something the editor does, by name, with the keys that do it. */
export interface EditorCommand {
  label: string;
  keys?: string;
  run: () => void;
}

export interface Item {
  key: string;
  /** Its drawing; none for a command, whose words say it. */
  icon?: LucideIcon;
  /** The path of the file it is, whose language's icon is drawn in place of `icon`. */
  file?: string;
  /** Its service's icon, drawn in place of `icon`. */
  service?: string;
  label: string;
  /** The heading it's under; items of one follow each other. */
  section?: string;
  detail?: string;
  tail?: string;
  /** The theme shown while it's pointed at. */
  theme?: string;
  /** Adds it and leaves the box open; null once it's added. */
  add?: (() => void) | null;
  run: (isBeside: boolean) => void;
  /** What picking it types in the box, which stays open: a folder's path. */
  types?: string;
}

/** What the box lists for what's typed, what it says when that's nothing, and the keys it takes. */
export interface Found {
  items: Item[];
  none: ComponentChildren;
  help: string;
  /** What couldn't be read, or isn't looked in, under the list. */
  note?: ComponentChildren;
}

export interface PaletteProps {
  /** What the box starts with: '' for files, COMMAND_MARK or THING_MARK. */
  start: string;
  open: OpenFunction[];
  /** What the file in front is of, whose files lead. */
  shown: string;
  commands: EditorCommand[];
  onOpen: (of: string, file: string, line: number, isBeside: boolean) => void;
  onAdd: (of: string, isBeside: boolean) => void;
  /** Opens a thing without showing it; an S3 file as a tab. */
  onKeep: (of: string, file?: string) => void;
  /** What opening something does here, said under the list; '' when there's nothing to say. */
  note: string;
  onClose: () => void;
}
