/** A choice between a few things, as a row of joined buttons with the pick tinted. */

import type { LucideIcon } from "lucide-preact";
import { Icon } from "../../Icon";
import { AR_SEG } from "./look";

export interface Option<T> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

interface SegmentsProps<T> {
  label: string;
  options: Option<T>[];
  value: T | null;
  onPick: (value: T) => void;
}

export function Segments<T extends string>({ label, options, value, onPick }: SegmentsProps<T>) {
  return (
    <fieldset class={AR_SEG} aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onPick(option.value)}
        >
          {option.icon ? <Icon of={option.icon} alone /> : null}
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
