/**
 * Download .zip in the open folder's panel: the whole folder (or bucket) as one .zip, everything below it. A click asks
 * the server what it would hold first (the same plan the picks' bar shows), then starts the download and says what's
 * coming, or says why not (too many files, too big, nothing in it) without starting one. Nothing is read until the
 * click, since counting a big folder lists up to 5,000 files.
 */

import { FileArchive } from "lucide-preact";
import { useEffect, useState } from "preact/hooks";
import { downloadZip, zipPlan } from "../../api/s3files";
import { humanSize } from "../../lib/progress";
import { Icon } from "../Icon";

type Zipping =
  | { state: "idle" }
  | { state: "counting" }
  | { state: "sent"; words: string }
  | { state: "refused"; words: string };

function saidOf(zipping: Zipping): string {
  if (zipping.state === "idle") return "";
  if (zipping.state === "counting") return "Counting what's in it…";
  return zipping.words;
}

function count(amount: number, word: string): string {
  return `${amount.toLocaleString("en-US")} ${word}${amount === 1 ? "" : "s"}`;
}

/** The folder's Download .zip button and what it said. `uri` is the folder's s3:// path, `name` the .zip's name. */
export function FolderZip({ uri, name }: { uri: string; name: string }) {
  const [zipping, setZipping] = useState<Zipping>({ state: "idle" });
  useEffect(() => setZipping({ state: "idle" }), [uri]);

  const save = () => {
    setZipping({ state: "counting" });
    zipPlan([uri], name)
      .then((plan) => {
        downloadZip([uri], plan.name);
        const words = `Downloading ${count(plan.files, "file")}, ${humanSize(plan.bytes)}, as ${plan.name}`;
        setZipping({ state: "sent", words });
      })
      .catch((error) => setZipping({ state: "refused", words: String(error?.message ?? error) }));
  };

  const isCounting = zipping.state === "counting";
  const said = saidOf(zipping);
  return (
    <div class={`aa-fz${zipping.state === "refused" ? " aa-bad" : ""}`}>
      <button
        type="button"
        class="aa-run"
        disabled={isCounting}
        onClick={save}
        title="Everything below this folder as one .zip, at most 5,000 files and 5 GB"
      >
        <Icon of={FileArchive} />
        Download .zip
      </button>
      {said ? (
        <p class="aa-fz-said" role="status">
          {said}
        </p>
      ) : null}
    </div>
  );
}
