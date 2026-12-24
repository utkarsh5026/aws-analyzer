/**
 * The uploads and copies under way, at the bottom right of every page of the app: how far, how long is left, each
 * file's state, Pause and Stop, then what landed, what didn't and why.
 */

import { CircleAlert, CircleCheck, Copy, FolderOpen, Pause, Play, Upload, X } from "lucide-preact";
import { CopyButton } from "../../../blocks/actions";
import { count } from "../../../lib/arrivals";
import { browseRoute } from "../../../lib/folder";
import { duration, humanSize } from "../../../lib/progress";
import { currentRoute } from "../../../state";
import { Icon } from "../../Icon";
import { GHOST } from "../../look";
import { forget, type ItemState, type Transfer, type TransferItem, transfers } from "./transfers";

const TRAY = [
  "aa-tray tw:fixed tw:right-[calc(20px_+_var(--right-side))] tw:bottom-5 tw:z-40 tw:flex tw:flex-col tw:gap-2.5 tw:w-[min(400px,calc(100vw_-_40px))]",
  "tw:text-[.86rem]",
].join(" ");
const CARD = [
  "aa-tray-card tw:border tw:border-line-2 tw:rounded-xl tw:bg-surface tw:overflow-hidden",
  "tw:[box-shadow:0_12px_34px_rgba(43,38,34,.18)] tw:[animation:aa-notice-in_.18s_ease-out]",
  "tw:motion-reduce:[animation:none]",
].join(" ");
const METER = [
  "aa-tray-meter tw:h-1 tw:mx-3.5 tw:mb-3 tw:rounded-full tw:bg-paper-2 tw:overflow-hidden tw:[&_i]:block",
  "tw:[&_i]:h-full tw:[&_i]:bg-accent tw:[&_i]:[transition:width_.15s_linear] tw:motion-reduce:[&_i]:[transition:none]",
].join(" ");
const ITEMS = [
  "aa-tray-items tw:m-0 tw:p-0 tw:list-none tw:max-h-[190px] tw:overflow-auto tw:border-t tw:border-t-line",
  "tw:[&_li]:grid tw:[&_li]:grid-cols-[minmax(0,1fr)_auto] tw:[&_li]:gap-x-2.5 tw:[&_li]:py-1.5 tw:[&_li]:px-3.5",
  "tw:[&_span]:font-mono tw:[&_span]:text-[.8rem] tw:[&_span]:overflow-hidden tw:[&_span]:text-ellipsis",
  "tw:[&_span]:whitespace-nowrap tw:[&_em]:not-italic tw:[&_em]:text-muted tw:[&_em]:text-[.8rem]",
  "tw:[&_em.aa-ok]:text-ok tw:[&_em.aa-bad]:text-bad tw:[&_small]:col-span-2 tw:[&_small]:text-bad",
].join(" ");
const ICON_BUTTON = "tw:inline-flex tw:items-center tw:justify-center tw:w-7 tw:h-7 tw:[&]:p-0";
const PERCENT = 100;
const ITEMS_SHOWN = 100;
const RATE_AFTER_SECONDS = 1;
const ORDER: Record<ItemState, number> = { failed: 0, sending: 1, waiting: 2, left: 3, done: 4 };
const WORDS = { upload: { doing: "Uploading", done: "uploaded" }, copy: { doing: "Copying", done: "copied" } };

function isUnderWay(transfer: Transfer): boolean {
  return transfer.state === "running" || transfer.state === "paused";
}

function titleOf(transfer: Transfer): string {
  const words = WORDS[transfer.kind];
  if (transfer.state === "paused") return "Paused";
  if (transfer.state === "running") return `${words.doing} ${count(transfer.items.length, "file")}`;
  const landed = `${transfer.landed.toLocaleString("en-US")} of ${count(transfer.items.length, "file")} ${words.done}`;
  if (transfer.state === "stopped") return `Stopped: ${landed}`;
  return transfer.landed === transfer.items.length ? `${count(transfer.landed, "file")} ${words.done}` : landed;
}

function progressWords(transfer: Transfer): string {
  const so = `${humanSize(transfer.sent)} of ${humanSize(transfer.bytes)}`;
  if (transfer.state === "paused") return `${so}. It carries on from here.`;
  if (transfer.seconds < RATE_AFTER_SECONDS || !transfer.sent) return so;
  const left = ((transfer.bytes - transfer.sent) / transfer.sent) * transfer.seconds;
  return `${so}, about ${duration(left)} left`;
}

function endWords(transfer: Transfer): string {
  if (transfer.problem) return transfer.problem;
  if (transfer.state === "stopped") return "Files that were whole stay in S3. Nothing is left half sent.";
  const failed = transfer.items.filter((item) => item.state === "failed").length;
  if (failed) return `${count(failed, "file")} didn't go: see why below.`;
  const same = transfer.kind === "copy" ? "The originals are where they were." : "S3 checked every byte.";
  return `In ${transfer.destination}. ${same}`;
}

function stateWords(item: TransferItem): string {
  if (item.state === "sending") return `${Math.floor((item.sent / Math.max(item.size, 1)) * PERCENT)}%`;
  return { waiting: "Waiting", done: "Done", failed: "Didn't go", left: "Not sent" }[item.state];
}

const CLASS_OF_STATE: Partial<Record<ItemState, string>> = { done: "aa-ok", failed: "aa-bad" };

function Items({ transfer }: { transfer: Transfer }) {
  const isCopying = transfer.kind === "copy" && isUnderWay(transfer);
  const sorted = [...transfer.items].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  if (isCopying && !sorted.some((item) => item.state === "failed")) return null;
  return (
    <ul class={ITEMS}>
      {sorted.slice(0, ITEMS_SHOWN).map((item) => (
        <li key={item.key}>
          <span title={item.key}>{item.key}</span>
          <em class={CLASS_OF_STATE[item.state]}>{stateWords(item)}</em>
          {item.why && item.why !== transfer.problem ? <small>{item.why}</small> : null}
        </li>
      ))}
    </ul>
  );
}

function Buttons({ transfer }: { transfer: Transfer }) {
  if (!isUnderWay(transfer)) {
    return (
      <button
        type="button"
        class={`${GHOST} ${ICON_BUTTON}`}
        aria-label="Close"
        title="Close"
        onClick={() => forget(transfer.id)}
      >
        <Icon of={X} alone />
      </button>
    );
  }
  const isPaused = transfer.state === "paused";
  return (
    <>
      {transfer.kind === "upload" ? (
        <button type="button" class={GHOST} onClick={isPaused ? transfer.resume : transfer.pause}>
          <Icon of={isPaused ? Play : Pause} />
          {isPaused ? "Resume" : "Pause"}
        </button>
      ) : null}
      <button type="button" class={GHOST} title="Files already in S3 stay there" onClick={transfer.stop}>
        Stop
      </button>
    </>
  );
}

function Landed({ transfer }: { transfer: Transfer }) {
  const landed = transfer.items.filter((item) => item.state === "done");
  if (isUnderWay(transfer) || !transfer.landed) return null;
  const paths = landed.map((item) => `s3://${transfer.bucket}/${item.key}`).join("\n");
  const route = currentRoute();
  const isThere = route.service === "s3" && route.command === "browse" && route.args.uri === transfer.destination;
  return (
    <div class="aa-tray-foot tw:flex tw:flex-wrap tw:gap-2 tw:py-2.5 tw:px-3.5 tw:border-t tw:border-t-line">
      {paths ? (
        <CopyButton text={paths} label={landed.length === 1 ? "Copy its s3:// path" : "Copy the s3:// paths"} />
      ) : null}
      {isThere ? null : (
        <a class={GHOST} href={browseRoute({ uri: transfer.destination })}>
          <Icon of={FolderOpen} />
          Open the folder
        </a>
      )}
    </div>
  );
}

function iconOf(transfer: Transfer) {
  if (isUnderWay(transfer)) return transfer.kind === "upload" ? Upload : Copy;
  return transfer.landed === transfer.items.length ? CircleCheck : CircleAlert;
}

function Card({ transfer }: { transfer: Transfer }) {
  const isGoing = isUnderWay(transfer);
  const isWhole = transfer.landed === transfer.items.length;
  const tone = isGoing ? "tw:text-accent" : isWhole ? "tw:text-ok" : "tw:text-warn";
  const width = `${transfer.bytes ? (transfer.sent / transfer.bytes) * PERCENT : 0}%`;
  return (
    <section class={CARD} aria-label={titleOf(transfer)}>
      <header class="tw:flex tw:items-center tw:gap-2 tw:pt-3 tw:px-3.5 tw:pb-1.5">
        <span class={tone}>
          <Icon of={iconOf(transfer)} size={17} alone />
        </span>
        <strong class="tw:flex-1" role="status">
          {titleOf(transfer)}
        </strong>
        <Buttons transfer={transfer} />
      </header>
      <p class="tw:m-0 tw:px-3.5 tw:pb-2.5 tw:text-muted tw:[overflow-wrap:anywhere]">
        {isGoing ? progressWords(transfer) : endWords(transfer)}
      </p>
      {isGoing ? (
        <div class={METER}>
          <i style={{ width }} />
        </div>
      ) : null}
      <Items transfer={transfer} />
      <Landed transfer={transfer} />
    </section>
  );
}

export function Tray() {
  if (!transfers.value.length) return null;
  return (
    <div class={TRAY}>
      {transfers.value.map((transfer) => (
        <Card key={transfer.id} transfer={transfer} />
      ))}
    </div>
  );
}
