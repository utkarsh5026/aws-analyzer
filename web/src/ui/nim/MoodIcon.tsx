/**
 * What says how things went when the mascot is off (the Appearance menu's switch): a plain line icon in the colour of
 * the news, on a soft tile where Nim would stand beside words, bare where Nim would be a small mark. Like Nim, it says
 * nothing the words beside it don't, so screen readers skip it.
 */

import {
  Bot,
  CircleCheck,
  CircleQuestionMark,
  Hourglass,
  Inbox,
  Info,
  LoaderCircle,
  LockKeyhole,
  type LucideIcon,
  OctagonAlert,
  SearchCheck,
  SearchX,
  TriangleAlert,
  Unplug,
} from "lucide-preact";
import type { Mood } from "../../lib/nim";

type Tone = "ok" | "warn" | "bad" | "accent" | "muted";

const FACES: Record<Mood, { icon: LucideIcon; tone: Tone }> = {
  "": { icon: Info, tone: "accent" },
  working: { icon: LoaderCircle, tone: "accent" },
  thinking: { icon: LoaderCircle, tone: "accent" },
  waiting: { icon: Hourglass, tone: "warn" },
  asking: { icon: CircleQuestionMark, tone: "accent" },
  napping: { icon: CircleCheck, tone: "ok" },
  cheering: { icon: CircleCheck, tone: "ok" },
  relieved: { icon: SearchCheck, tone: "ok" },
  worried: { icon: TriangleAlert, tone: "warn" },
  flopped: { icon: OctagonAlert, tone: "bad" },
  puzzled: { icon: SearchX, tone: "muted" },
  empty: { icon: Inbox, tone: "muted" },
  locked: { icon: LockKeyhole, tone: "warn" },
  offline: { icon: Unplug, tone: "bad" },
};

const TILE_SIZE = 44;
const ICON_IN_TILE = 22;
/** How much of a small Nim's box a bare icon fills. */
const ICON_IN_MARK = 0.8;

interface MoodIconProps {
  mood: Mood;
  /** The icon alone, for a mark in a button or beside a line. */
  isBare?: boolean;
  /** How wide and high a bare one's box is, in pixels: what a small Nim would take. */
  size?: number;
  /** Stands for the agent, whose calm face is its own icon. */
  isAgent?: boolean;
}

export function MoodIcon({ mood, isBare = false, size = TILE_SIZE, isAgent = false }: MoodIconProps) {
  const { icon, tone } = FACES[mood];
  const Drawing = isAgent && !mood ? Bot : icon;
  const box = isBare ? size : TILE_SIZE;
  const looks = ["aa-mood-icon", `aa-news-${tone}`, isBare ? "" : "aa-tiled", mood ? `aa-is-${mood}` : "aa-is-calm"];
  return (
    <span class={looks.filter(Boolean).join(" ")} style={{ width: `${box}px`, height: `${box}px` }} aria-hidden="true">
      <Drawing size={isBare ? Math.round(size * ICON_IN_MARK) : ICON_IN_TILE} strokeWidth={2} />
    </span>
  );
}
