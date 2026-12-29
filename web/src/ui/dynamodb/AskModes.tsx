/** The three ways to ask on a table's Query tab, at the foot of the box of each. */

import { Bug, ListFilter, PenLine } from "lucide-preact";
import { type AskMode, CHECK_MODE, FIELDS_MODE, WORDS_MODE } from "../../lib/queryWriter";
import { Icon } from "../Icon";
import { SEG } from "../look";

const WAYS = [
  { mode: WORDS_MODE, label: "In words", icon: PenLine, about: "Say what you want, and an agent writes the query" },
  {
    mode: FIELDS_MODE,
    label: "Pick fields",
    icon: ListFilter,
    about: "Say which items by their fields: no model needed",
  },
  {
    mode: CHECK_MODE,
    label: "Check a query",
    icon: Bug,
    about: "Paste a query that fails, to see why and get one that works",
  },
];
const LOOK = [
  "aa-qw-modes",
  SEG,
  "tw:[&:is(html_*)_button]:[font-family:inherit] tw:[&_button]:inline-flex tw:[&_button]:items-center",
  "tw:[&_button]:gap-1.5 tw:[&_button]:whitespace-nowrap",
].join(" ");

export function AskModes({ mode, onPick }: { mode: AskMode; onPick: (mode: AskMode) => void }) {
  return (
    <fieldset class={LOOK}>
      <legend class="aa-sr tw:sr-only">How to ask</legend>
      {WAYS.map((way) => (
        <button
          key={way.mode}
          type="button"
          class={way.mode === mode ? "aa-on" : ""}
          aria-pressed={way.mode === mode}
          title={way.about}
          onClick={() => onPick(way.mode)}
        >
          <Icon of={way.icon} />
          {way.label}
        </button>
      ))}
    </fieldset>
  );
}
