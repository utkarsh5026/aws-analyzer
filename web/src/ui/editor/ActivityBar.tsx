/**
 * The code editor's activity bar, as VS Code's: an icon for each panel of the side, the one open with a line at its
 * edge, and the gear with the themes and the code's size at the foot.
 */

import type { IconType } from "react-icons";
import { VscFiles, VscListTree, VscSearch, VscWarning } from "react-icons/vsc";
import { ThemeMenu } from "../lambda/EditorTheme";
import { Codicon } from "./codicons";

export type SidePanel = "files" | "search" | "outline" | "marks";

interface PanelWords {
  key: SidePanel;
  label: string;
  keys?: string;
  icon: IconType;
}

const PANELS: PanelWords[] = [
  { key: "files", label: "Explorer", keys: "Ctrl Shift E", icon: VscFiles },
  { key: "search", label: "Search", keys: "Ctrl Shift F", icon: VscSearch },
  { key: "outline", label: "Outline", icon: VscListTree },
  { key: "marks", label: "Lines worth a look", icon: VscWarning },
];

const BAR = ["aa-ce-rail tw:flex tw:flex-none tw:w-12 tw:flex-col tw:border-r tw:border-r-line tw:bg-paper"].join(" ");
const ACTIVITY = [
  "tw:relative tw:grid tw:place-items-center tw:w-full tw:h-12 tw:p-0 tw:border-0 tw:[background:none]",
  "tw:text-muted tw:cursor-pointer tw:hover:text-ink tw:aria-pressed:text-ink tw:aria-expanded:text-ink",
  "tw:aria-pressed:[box-shadow:inset_2px_0_0_var(--accent)]",
].join(" ");
const ACTIVITY_SIZE = 24;

export function panelLabel(panel: SidePanel): string {
  return PANELS.find(({ key }) => key === panel)?.label ?? "";
}

/** `shown` is the panel open, null for none. */
export function ActivityBar({ shown, onShow }: { shown: SidePanel | null; onShow: (panel: SidePanel) => void }) {
  return (
    <nav class={BAR} aria-label="Side panels">
      {PANELS.map(({ key, label, keys, icon }) => (
        <button
          key={key}
          type="button"
          class={ACTIVITY}
          aria-label={label}
          title={keys ? `${label} (${keys})` : label}
          aria-pressed={shown === key}
          onClick={() => onShow(key)}
        >
          <Codicon of={icon} size={ACTIVITY_SIZE} />
        </button>
      ))}
      <span class="tw:mt-auto tw:[&>span]:w-full">
        <ThemeMenu class={ACTIVITY} isManage />
      </span>
    </nav>
  );
}
