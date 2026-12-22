/**
 * Copying picked files and folders to another place in S3, on the right of the list: the same review as an upload.
 * The bytes stay inside AWS and the originals stay where they are.
 */

import { Clock } from "lucide-preact";
import { useState } from "preact/hooks";
import { type ArrivalPlan, planCopy } from "../../../api/s3arrivals";
import type { BrowsedEntry } from "../../../api/types";
import { type Choices, count, goingOf, NO_CHOICES, type Row } from "../../../lib/arrivals";
import { Icon } from "../../Icon";
import { GHOST } from "../../look";
import { AR_SUB } from "./look";
import { Review } from "./Review";
import { recentPlaces, rememberPlace } from "./recent";
import { startCopy } from "./transfers";
import { PanelClose } from "./UploadPanel";

interface CopyPanelProps {
  picks: BrowsedEntry[];
  text: string;
  onText: (text: string) => void;
  onScreen: string;
  onClose: () => void;
}

function picksWords(picks: BrowsedEntry[]): string {
  const [first] = picks;
  if (picks.length === 1 && first) return first.kind === "file" ? first.name : `${first.name}/`;
  const folders = picks.filter((pick) => pick.kind === "folder").length;
  const files = picks.length - folders;
  const parts = [folders ? count(folders, "folder") : "", files ? count(files, "file") : ""];
  return parts.filter(Boolean).join(" and ");
}

export function CopyPanel({ picks, text, onText, onScreen, onClose }: CopyPanelProps) {
  const [choices, setChoices] = useState<Choices>(NO_CHOICES);
  const [recent] = useState(recentPlaces);
  const uris = picks.map((pick) => pick.uri);
  const start = (plan: ArrivalPlan, rows: Row[]) => {
    const files = goingOf(rows).map((row) => ({
      source: row.file.source,
      key: row.target,
      size: row.size,
      storage_class: row.file.storage_class,
      replace: row.replaces,
    }));
    const destination = `s3://${plan.bucket}/${plan.prefix}`;
    startCopy(plan.bucket, destination, files);
    rememberPlace(destination);
    onClose();
  };
  const others = recent.filter((uri) => uri !== text);
  return (
    <Review
      kind="copy"
      sending={uris.join("\n")}
      ask={(destination) => planCopy(destination, uris)}
      text={text}
      onText={onText}
      onScreen={onScreen}
      choices={choices}
      onChoices={setChoices}
      onPlan={() => undefined}
      onStart={start}
      onCancel={onClose}
      cancelWords="Cancel"
      title={`Copy ${picksWords(picks)} to…`}
      close={<PanelClose onClose={onClose} />}
    >
      <p class={`${AR_SUB} tw:[&]:-mt-1.5`}>{`Copying ${picksWords(picks)}. The originals stay where they are.`}</p>
      {others.length ? (
        <div class="tw:flex tw:flex-wrap tw:gap-1.5">
          {others.map((uri) => (
            <button key={uri} type="button" class={GHOST} onClick={() => onText(uri)}>
              <Icon of={Clock} />
              {uri}
            </button>
          ))}
        </div>
      ) : null}
    </Review>
  );
}
