/**
 * What every part of a drawn payload shares: the words being searched for, the value picked (whose Python the bar below
 * shows), where links to AWS things open, and the name its tables' columns are remembered under.
 */

import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { Home } from "../../lib/links";
import { type Payload, type Plain, pathKey } from "../../lib/payload/types";

export interface PickedValue {
  payload: Payload;
  path: string[];
  value: Plain;
}

export interface Reading {
  /** In lowercase; '' when nothing's searched. */
  words: string;
  picked: PickedValue | null;
  onPick: (value: PickedValue) => void;
  home: Home;
  remembersAs: string;
  /** A short payload is shown with everything open. */
  isShort: boolean;
}

export const ReadingContext = createContext<Reading>({
  words: "",
  picked: null,
  onPick: () => undefined,
  home: { region: "", account: "" },
  remembersAs: "",
  isShort: true,
});

export function useReading(): Reading {
  return useContext(ReadingContext);
}

/** What makes a value one that can be picked: its click, and whether it's the one picked now. */
export function usePickable(payload: Payload, path: string[], value: Plain) {
  const { picked, onPick } = useReading();
  const isPicked = picked?.payload === payload && pathKey(picked.path) === pathKey(path);
  return { isPicked, pick: () => onPick({ payload, path, value }) };
}
