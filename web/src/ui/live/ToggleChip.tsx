/** A chip that's on or off, over a live list. */

import { CHIP } from "../look";

export function ToggleChip(props: { label: string; isOn: boolean; onToggle: () => void; title?: string }) {
  return (
    <button
      type="button"
      class={`${CHIP} tw:font-sans${props.isOn ? " aa-on" : ""}`}
      aria-pressed={props.isOn}
      title={props.title}
      onClick={props.onToggle}
    >
      {props.label}
    </button>
  );
}
