/**
 * Adding files to S3, on the right of the list: drop or choose files, folders or an archive, see how they'll be laid
 * out where they're going, and send them. An archive is shown as what's inside it, to unpack or keep as one file.
 * When the server wasn't started with --allow-uploads, it says how to turn that on.
 */

import { FileArchive, FolderInput, FolderOpen, FolderPlus, Upload, X } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type ArrivalPlan, planUpload } from "../../../api/s3arrivals";
import { CopyButton } from "../../../blocks/actions";
import { type Choices, count, goingOf, NO_CHOICES, type Row } from "../../../lib/arrivals";
import { md5 } from "../../../lib/md5";
import { humanSize } from "../../../lib/progress";
import { Icon } from "../../Icon";
import { B_PRE, GHOST, RUN, SPIN } from "../../look";
import { FileIcon } from "../FileIcon";
import { type Batch, filesFromBox, type LocalFile, type PackedBatch, sentBy } from "./incoming";
import { AR_CARD, AR_SUB, AR_TITLE } from "./look";
import { Review } from "./Review";
import { rememberPlace } from "./recent";
import { Segments } from "./Segments";
import { startUpload } from "./transfers";
import type { Planned } from "./usePlan";

const ZONE = [
  "aa-ar-zone tw:py-8 tw:px-4 tw:border-[1.5px] tw:border-dashed tw:border-line-2 tw:rounded-[10px] tw:bg-surface",
  "tw:text-center tw:text-muted tw:[&>svg]:text-accent",
].join(" ");
const ICON_BIG = 26;
/** Past this, S3's ETag isn't the file's MD5: most tools send bigger files in pieces. */
const HASHED_MOST = 16 * 1024 ** 2;
const HASHED_TOTAL = 128 * 1024 ** 2;
const TURN_ON = "aws-analyzer serve --allow-uploads";

export function PanelClose({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      class={`${GHOST} tw:inline-flex tw:items-center tw:justify-center tw:w-7 tw:h-7 tw:[&]:p-0`}
      onClick={onClose}
      aria-label="Close"
      title="Close"
    >
      <Icon of={X} alone />
    </button>
  );
}

/** What stands in the panel's place when the server may not write to S3. */
export function UploadsOff({ onClose }: { onClose: () => void }) {
  return (
    <>
      <div class="tw:flex tw:items-start tw:gap-2.5">
        <h2 class={`${AR_TITLE} tw:flex-1`}>Uploads are off</h2>
        <PanelClose onClose={onClose} />
      </div>
      <p class="tw:m-0">
        This page only reads your AWS account unless you say otherwise. To upload and copy files, stop the server and
        start it again with:
      </p>
      <pre class={`${B_PRE} tw:m-0`}>{TURN_ON}</pre>
      <div>
        <CopyButton text={TURN_ON} />
      </div>
      <p class={AR_SUB}>
        It never deletes or moves anything, and it asks before it replaces a file. The role needs s3:PutObject on the
        bucket.
      </p>
    </>
  );
}

function PickButtons({ onFiles }: { onFiles: (files: LocalFile[]) => void }) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  useEffect(() => folder.current?.setAttribute("webkitdirectory", ""), []);
  const picked = (event: { currentTarget: HTMLInputElement }) => {
    const chosen = filesFromBox(event.currentTarget.files ?? new DataTransfer().files);
    event.currentTarget.value = "";
    if (chosen.length) onFiles(chosen);
  };
  return (
    <>
      <input ref={files} type="file" multiple style={{ display: "none" }} onChange={picked} aria-label="Files" />
      <input ref={folder} type="file" style={{ display: "none" }} onChange={picked} aria-label="A folder" />
      <button type="button" class={RUN} onClick={() => files.current?.click()}>
        Choose files
      </button>
      <button type="button" class={GHOST} onClick={() => folder.current?.click()}>
        <Icon of={FolderOpen} />
        Choose a folder
      </button>
    </>
  );
}

function DropZone({ uri, onFiles }: { uri: string; onFiles: (files: LocalFile[]) => void }) {
  return (
    <div class={ZONE}>
      <Icon of={Upload} size={ICON_BIG} alone />
      <p class="tw:mt-1.5 tw:mx-0 tw:mb-3.5">
        <strong class="tw:block tw:text-ink tw:text-base">Drop files, folders or a zip here</strong>A zip or .tar.gz
        opens so you can see what's inside. Nothing is sent until you say so.
      </p>
      <div class="tw:flex tw:flex-wrap tw:justify-center tw:gap-2">
        <PickButtons onFiles={onFiles} />
      </div>
      {uri ? <p class={`${AR_SUB} tw:[&]:mt-3.5`}>{`They go into ${uri} unless you pick another place.`}</p> : null}
    </div>
  );
}

function packedWords(packed: PackedBatch): string {
  const { archive, file, cant } = packed;
  if (!archive) return `${humanSize(file.size)}. ${cant}, so it goes as one file.`;
  const unpacked = archive.files.reduce((total, each) => total + each.size, 0);
  const inside = `${count(archive.files.length, "file")} inside, ${humanSize(file.size)} packed, ${humanSize(unpacked)} unpacked.`;
  if (!archive.unsafe) return inside;
  return `${inside} ${count(archive.unsafe, "entry").replace("entrys", "entries")} left out: links, or paths pointing outside it.`;
}

interface ArchiveCardProps {
  packed: PackedBatch;
  onChange: (packed: PackedBatch) => void;
  onRemove: () => void;
}

function ArchiveCard({ packed, onChange, onRemove }: ArchiveCardProps) {
  const { archive } = packed;
  return (
    <section class={`${AR_CARD} tw:[&]:mt-0`} aria-label={packed.file.name}>
      <div class="tw:flex tw:items-start tw:gap-2.5">
        <FileIcon kind="archive" size={ICON_BIG} />
        <div class="tw:flex-1 tw:min-w-0">
          <p class="tw:m-0 tw:font-mono tw:text-[.88rem] tw:font-semibold tw:[overflow-wrap:anywhere]">
            {packed.file.name}
          </p>
          <p class={`${AR_SUB} tw:[&]:mt-0.5`}>{packedWords(packed)}</p>
        </div>
        <button type="button" class={GHOST} onClick={onRemove}>
          Remove
        </button>
      </div>
      {archive ? (
        <div class="tw:flex tw:flex-wrap tw:gap-2 tw:mt-2.5">
          <Segments
            label="What to do with this archive"
            options={[
              { value: "unpack", label: "Unpack it", icon: FolderOpen },
              { value: "keep", label: "Keep it zipped", icon: FileArchive },
            ]}
            value={packed.isUnpacked ? "unpack" : "keep"}
            onPick={(value) => onChange({ ...packed, isUnpacked: value === "unpack" })}
          />
          {packed.isUnpacked ? (
            <Segments
              label="Where its files go"
              options={[
                { value: "here", label: "Straight into the folder", icon: FolderInput },
                { value: "own", label: `Into ${archive.folder}/`, icon: FolderPlus },
              ]}
              value={packed.isWrapped ? "own" : "here"}
              onPick={(value) => onChange({ ...packed, isWrapped: value === "own" })}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

async function bytesOfFile(file: LocalFile): Promise<Uint8Array> {
  if (file.source instanceof Blob) return new Uint8Array(await file.source.arrayBuffer());
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for await (const chunk of file.source()) parts.push(chunk);
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/**
 * The files whose bytes are the ones already in S3 under their name, by their place in the plan: S3 keeps a small
 * file's MD5, so only small files whose name and size match are read here.
 */
async function sameFiles(plan: ArrivalPlan, files: LocalFile[]): Promise<Set<number>> {
  const same = new Set<number>();
  let read = 0;
  for (const [index, planned] of plan.files.entries()) {
    const file = files[index];
    const isWorthIt = planned.state === "taken" && planned.there_size === planned.size && planned.size <= HASHED_MOST;
    if (!file || !isWorthIt || !/^[0-9a-f]{32}$/.test(planned.there_etag) || read > HASHED_TOTAL) continue;
    read += planned.size;
    const hash = await bytesOfFile(file).then(md5, () => "");
    if (hash === planned.there_etag) same.add(index);
  }
  return same;
}

function sendingKey(files: LocalFile[]): string {
  return files.map((file) => `${file.size} ${file.path}`).join("\n");
}

export interface UploadPanelProps {
  batches: Batch[];
  onBatches: (batches: Batch[]) => void;
  /** Something dropped is still being read. */
  isReading: boolean;
  problem: string;
  onFiles: (files: LocalFile[]) => void;
  text: string;
  onText: (text: string) => void;
  onScreen: string;
  onComing: (names: string[]) => void;
  onClose: () => void;
}

export function UploadPanel(props: UploadPanelProps) {
  const { batches, onBatches, onFiles, onScreen, onClose, text } = props;
  const [choices, setChoices] = useState<Choices>(NO_CHOICES);
  const files = useMemo(() => batches.flatMap(sentBy), [batches]);
  const sending = sendingKey(files);
  const close = <PanelClose onClose={onClose} />;

  const change = (batch: Batch, packed: PackedBatch | null) => {
    setChoices(NO_CHOICES);
    onBatches(batches.flatMap((each) => (each.id === batch.id ? (packed ? [{ ...each, packed }] : []) : [each])));
  };
  const planned = ({ plan }: Planned) => {
    setChoices((before) => ({ ...before, same: new Set() }));
    if (plan) void sameFiles(plan, files).then((same) => same.size && setChoices((before) => ({ ...before, same })));
  };
  const start = (plan: ArrivalPlan, rows: Row[]) => {
    const uploads = goingOf(rows).flatMap((row) => {
      const file = files[row.index];
      if (!file) return [];
      return [{ bucket: plan.bucket, key: row.target, replace: row.replaces, size: file.size, source: file.source }];
    });
    const destination = `s3://${plan.bucket}/${plan.prefix}`;
    startUpload(plan.bucket, destination, uploads, plan.parts_over);
    rememberPlace(destination);
    onClose();
  };
  const reading = props.isReading ? (
    <p class={AR_SUB} role="status">
      <span class={`${SPIN} tw:[vertical-align:-2px]`} aria-hidden="true" /> Reading the list of files…
    </p>
  ) : null;
  const problem = props.problem ? (
    <p class="tw:m-0 tw:text-bad" role="alert">
      {props.problem}
    </p>
  ) : null;

  if (!files.length) {
    return (
      <>
        <div class="tw:flex tw:items-start tw:gap-2.5">
          <h2 class={`${AR_TITLE} tw:flex-1`}>Add files to S3</h2>
          {close}
        </div>
        {problem}
        {reading ?? <DropZone uri={onScreen} onFiles={onFiles} />}
      </>
    );
  }
  return (
    <Review
      kind="upload"
      sending={sending}
      ask={(destination) =>
        planUpload(
          destination,
          files.map(({ path, size }) => ({ path, size })),
        )
      }
      text={text}
      onText={props.onText}
      onScreen={onScreen}
      choices={choices}
      onChoices={setChoices}
      onPlan={planned}
      onComing={props.onComing}
      onStart={start}
      onCancel={() => {
        setChoices(NO_CHOICES);
        onBatches([]);
      }}
      cancelWords="Choose others"
      title={`${count(files.length, "file")} to upload`}
      close={close}
    >
      {problem}
      {reading}
      {batches.map((batch) =>
        batch.packed ? (
          <ArchiveCard
            key={batch.id}
            packed={batch.packed}
            onChange={(packed) => change(batch, packed)}
            onRemove={() => change(batch, null)}
          />
        ) : null,
      )}
    </Review>
  );
}
