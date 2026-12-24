/**
 * What's around every look: the scene while it reads, with how far it is and Stop, the error in words when it couldn't,
 * and once it has read, the look itself over a quiet line that says what was read, when, and Read again.
 */

import { RotateCw, Square } from "lucide-preact";
import type { ComponentChildren } from "preact";
import type { LookProgress } from "../../../api/s3looks";
import { readAgo } from "../../../lib/ago";
import { humanSize } from "../../../lib/progress";
import { Icon } from "../../Icon";
import { GHOST, SPIN, STATUS } from "../../look";
import { Trouble } from "../../nim/Said";
import { whole } from "../../overview/Parts";
import { Waiting } from "../../scenes/Scene";
import type { LookRead } from "./useLook";

const PLAIN_ICON = "tw:[&]:inline-flex tw:[&]:items-center tw:[&]:gap-1.5";
const METER = "tw:block tw:h-1 tw:w-60 tw:mx-auto tw:rounded-full tw:bg-paper-2 tw:overflow-hidden";
const PERCENT = 100;

interface FrameProps<Page> {
  read: LookRead<Page>;
  /** What it's doing, for the wait: 'Adding up every file below s3://...'. */
  doing: string;
  /** What it reads, for the line under it: 'names, sizes and dates only'. */
  reads: string;
  /** What Stop says: what the look still shows of a read cut short. */
  stopLabel?: string;
  children: (page: Page) => ComponentChildren;
}

function farSoFar(progress: LookProgress): string {
  if (!progress.files) return "";
  const of = progress.total ? ` of ${whole(progress.total)}` : "";
  const bytes = progress.size ? `, ${humanSize(progress.size)}` : "";
  return `${progress.doing ? `${progress.doing}: ` : ""}${whole(progress.files)}${of}${bytes} so far`;
}

function Reading({ read, doing, stopLabel }: { read: LookRead<unknown>; doing: string; stopLabel: string }) {
  const far = farSoFar(read.progress);
  const share = read.progress.total ? read.progress.files / read.progress.total : 0;
  return (
    <div role="status" class="tw:flex tw:flex-col tw:items-center tw:gap-2.5">
      <Waiting service="s3">{`${doing}${far ? ` · ${far}` : ""}…`}</Waiting>
      {share ? (
        <span class={METER} aria-hidden="true">
          <i class="tw:block tw:h-full tw:bg-accent" style={{ width: `${share * PERCENT}%` }} />
        </span>
      ) : null}
      <button type="button" class={`${GHOST} ${PLAIN_ICON}`} onClick={read.stop} disabled={read.isStopping}>
        <Icon of={Square} />
        {read.isStopping ? "Stopping…" : stopLabel}
      </button>
    </div>
  );
}

export function LookFrame<Page extends { read_at: string }>(props: FrameProps<Page>) {
  const { read, doing, reads, stopLabel = "Stop", children } = props;
  if (read.isReading && !read.page) return <Reading read={read} doing={doing} stopLabel={stopLabel} />;
  return (
    <>
      {read.isReading ? (
        <p class={`${STATUS} tw:[&]:my-0`} role="status">
          <span class={SPIN} aria-hidden="true" />
          {`Reading it again${read.progress.files ? ` · ${farSoFar(read.progress)}` : ""}…`}
          <button type="button" class={GHOST} onClick={read.stop} disabled={read.isStopping}>
            Stop
          </button>
        </p>
      ) : null}
      {read.error ? <Trouble>{read.error}</Trouble> : null}
      {read.page ? (
        <div class="tw:contents" key={read.page.read_at}>
          {children(read.page)}
        </div>
      ) : null}
      {read.isReading ? null : (
        <p class={`${STATUS} aa-an-foot tw:[&]:my-0`}>
          {read.page ? `Read ${readAgo(read.page.read_at)}: ${reads}.` : ""}
          <button type="button" class={`${GHOST} ${PLAIN_ICON}`} onClick={() => read.start()}>
            <Icon of={RotateCw} />
            Read again
          </button>
        </p>
      )}
    </>
  );
}
