/**
 * The panel on the right of the list while files are on their way in, what shows over the page while files are dragged
 * across it, and the lines beside the list: names coming into this folder, and lines copied and waiting to be pasted.
 */

import { ClipboardPaste, Upload } from "lucide-preact";
import { count } from "../../../lib/arrivals";
import { Icon } from "../../Icon";
import { GHOST, RUN } from "../../look";
import { CopyPanel } from "./CopyPanel";
import { UploadPanel, UploadsOff } from "./UploadPanel";
import type { Arrivals } from "./useArrivals";

const PANEL = [
  "aa-ar tw:sticky tw:top-[calc(var(--bar)_+_10px)] tw:flex tw:flex-col tw:gap-3 tw:min-w-0 tw:py-3.5 tw:px-4",
  "tw:max-h-[max(420px,calc(100vh_-_220px))] tw:overflow-auto tw:border tw:border-line tw:rounded-xl tw:bg-paper",
  "tw:[box-shadow:var(--shadow)] tw:[&>*]:flex-none",
].join(" ");
const VEIL = [
  "aa-ar-veil tw:fixed tw:left-0 tw:right-0 tw:bottom-0 tw:top-[var(--bar)] tw:z-50 tw:grid tw:place-items-center",
  "tw:pointer-events-none tw:[background:color-mix(in_srgb,var(--page)_55%,transparent)]",
].join(" ");
const VEIL_CARD = [
  "tw:flex tw:flex-col tw:items-center tw:gap-1.5 tw:py-7 tw:px-11 tw:border-2 tw:border-dashed tw:border-accent",
  "tw:rounded-2xl tw:bg-surface tw:text-[1.05rem] tw:[&_svg]:text-accent tw:[&_code]:text-accent",
].join(" ");
const STRIP = [
  "tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:mb-2.5 tw:py-2 tw:px-3 tw:border tw:border-dashed",
  "tw:border-accent tw:rounded-[9px] tw:bg-accent-soft tw:text-[.84rem]",
].join(" ");
const VEIL_ICON = 30;
const NAMES_SHOWN = 4;

interface PanelProps {
  arrivals: Arrivals;
  canWrite: boolean;
  onScreen: string;
  isHidden: boolean;
  onComing: (names: string[]) => void;
}

/** Hidden, not gone, while a file is looked at, so what was chosen is kept. */
export function ArrivalPanel({ arrivals, canWrite, onScreen, isHidden, onComing }: PanelProps) {
  const { arriving } = arrivals;
  if (!arriving) return null;
  const close = () => {
    onComing([]);
    arrivals.close();
  };
  return (
    <aside
      class={PANEL}
      style={isHidden ? { display: "none" } : undefined}
      aria-label={arriving.kind === "upload" ? "Upload files" : "Copy files"}
    >
      {!canWrite ? <UploadsOff onClose={close} /> : null}
      {canWrite && arriving.kind === "upload" ? (
        <UploadPanel
          batches={arriving.batches}
          onBatches={arrivals.setBatches}
          isReading={arrivals.isReading}
          problem={arrivals.problem}
          onFiles={(files) => arrivals.add(files, onScreen)}
          text={arriving.text}
          onText={arrivals.setText}
          onScreen={onScreen}
          onComing={onComing}
          onClose={close}
        />
      ) : null}
      {canWrite && arriving.kind === "copy" ? (
        <CopyPanel
          key={arriving.picks.map((pick) => pick.uri).join("\n")}
          picks={arriving.picks}
          text={arriving.text}
          onText={arrivals.setText}
          onScreen={onScreen}
          onClose={close}
        />
      ) : null}
    </aside>
  );
}

export function DropVeil({ uri }: { uri: string }) {
  return (
    <div class={VEIL}>
      <div class={VEIL_CARD}>
        <Icon of={Upload} size={VEIL_ICON} alone />
        <strong>{uri ? "Drop to add them here" : "Drop, then pick a bucket"}</strong>
        {uri ? <code>{uri}</code> : null}
        <span class="tw:text-muted tw:text-[.85rem]">Or on a folder in the list. Nothing is sent yet.</span>
      </div>
    </div>
  );
}

/** The names on their way into the folder on screen, above its list. */
export function ComingIn({ names }: { names: string[] }) {
  if (!names.length) return null;
  const more = names.length - NAMES_SHOWN;
  return (
    <p class={`${STRIP} aa-ar-coming tw:[&]:mt-0 tw:mx-0`}>
      <strong>Coming in, not sent yet:</strong>
      {names.slice(0, NAMES_SHOWN).map((name) => (
        <code key={name}>{name}</code>
      ))}
      {more > 0 ? `and ${more.toLocaleString("en-US")} more` : null}
    </p>
  );
}

export function ClipBar({ arrivals, uri }: { arrivals: Arrivals; uri: string }) {
  const { clip } = arrivals;
  if (!clip.length || arrivals.arriving) return null;
  return (
    <div class={`${STRIP} aa-ar-clip`} role="status">
      <span class="tw:flex-1 tw:min-w-[180px]">
        <strong>{`${count(clip.length, "line")} copied.`}</strong> Open a folder and paste <kbd>Ctrl V</kbd>
      </span>
      <button
        type="button"
        class={`${RUN} tw:[&]:py-1 tw:[&]:px-3`}
        disabled={!uri}
        onClick={() => arrivals.openCopy(clip, uri)}
      >
        <Icon of={ClipboardPaste} alone />
        Paste here
      </button>
      <button type="button" class={GHOST} onClick={() => arrivals.setClip([])}>
        Forget them
      </button>
    </div>
  );
}
