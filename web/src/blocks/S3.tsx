/**
 * The S3 blocks' components, drawn from the JSON the server sends (s3Types.ts), with no HTML from it: a picture, a
 * sound or video, a PDF's pages with a full-size view to step through, a Word or PDF document laid out, the treemap
 * of where a folder's space goes, and the overview's fixes and grid of checks. Every name and word is text (JSX
 * escapes it): it comes from a bucket.
 */

import { ChevronLeft, ChevronRight, X } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import { squarify } from "../lib/treemap";
import { Icon } from "../ui/Icon";
import { B_H, GHOST } from "../ui/look";
import { Prose } from "./actions";
import { safeHref } from "./bedrockParts";
import { barWidth, groupFlow, headingLevel, isHeading, pictureOf, pictureSource, stepPage } from "./s3Parts";
import type {
  CheckGridBlock,
  FixesBlock,
  FlowBlock,
  FlowItem,
  GridRow,
  ImageBlock,
  MediaBlock,
  PagesBlock,
  Picture,
  TreemapBlock,
} from "./s3Types";

const MAP_ASPECT = 3.4;
const LABELLED_SHARE = 0.025;
const PERCENT = 100;
const GRID_COLUMNS = (checks: number) => `minmax(150px,1.6fr) repeat(${checks},minmax(84px,1fr)) minmax(120px,1fr)`;

const S3_MISSING = [
  "aa-s3-missing tw:m-0 tw:py-1.5 tw:px-2.5 tw:border tw:border-dashed tw:border-line-2 tw:rounded-lg",
  "tw:text-muted tw:text-[.85rem]",
].join(" ");
const S3_PAGE = [
  "aa-s3-page tw:block tw:w-full tw:p-0 tw:border tw:border-line tw:rounded-md tw:[background:#fff]",
  "tw:cursor-zoom-in tw:hover:border-accent tw:[&_img]:block tw:[&_img]:w-full tw:[&_img]:h-auto",
  "tw:[&_img]:rounded-md",
].join(" ");
const S3_VIEWER = [
  "aa-s3-viewer tw:max-w-[min(96vw,1100px)] tw:max-h-[94vh] tw:p-3 tw:border tw:border-line tw:rounded-[10px]",
  "tw:bg-paper tw:text-ink tw:backdrop:[background:rgb(0_0_0/55%)]",
  "tw:[&_figure]:m-0 tw:[&_figure]:text-center tw:[&_img]:max-w-full tw:[&_img]:max-h-[80vh]",
  "tw:[&_img]:h-auto tw:[&_img]:[background:#fff] tw:[&_figcaption]:mt-1.5 tw:[&_figcaption]:text-muted",
  "tw:[&_figcaption]:text-[.82rem]",
].join(" ");
const S3_FLOW = [
  "aa-s3-flow tw:max-w-[46rem] tw:py-[18px] tw:px-[22px] tw:border tw:border-line tw:rounded-[10px]",
  "tw:bg-paper tw:leading-[1.6] tw:[&>*+*]:mt-2.5 tw:[&_ul]:m-0 tw:[&_ul]:pl-[1.4em]",
].join(" ");
const S3_FLOW_P = "aa-s3-flow-p tw:m-0 tw:whitespace-pre-wrap";
const S3_FLOW_HEADS = [
  "aa-s3-flow-h tw:m-0 tw:font-semibold tw:text-[1.3rem]",
  "aa-s3-flow-h tw:m-0 tw:font-semibold tw:text-[1.15rem]",
  "aa-s3-flow-h tw:m-0 tw:font-semibold tw:text-[1.04rem]",
  "aa-s3-flow-h tw:m-0 tw:font-semibold",
];
const S3_FLOW_PAGE = [
  "aa-s3-flow-page tw:pt-1.5 tw:border-t tw:border-dashed tw:border-line-2 tw:text-muted tw:text-[.78rem]",
  "tw:[letter-spacing:.04em] tw:uppercase",
].join(" ");
const S3_FLOW_TABLE = [
  "aa-s3-flow-table tw:overflow-x-auto tw:[&_table]:border-collapse tw:[&_table]:text-[.88rem]",
  "tw:[&_:is(th,td)]:py-1 tw:[&_:is(th,td)]:px-2 tw:[&_:is(th,td)]:border tw:[&_:is(th,td)]:border-line",
  "tw:[&_:is(th,td)]:text-left tw:[&_:is(th,td)]:align-top",
].join(" ");
const TM_NAME = "aa-tm-name tw:overflow-hidden tw:font-mono tw:font-semibold tw:text-ellipsis tw:whitespace-nowrap";
const TM_TILE = [
  "aa-tm-tile tw:absolute tw:flex tw:flex-col tw:justify-end tw:gap-[1px] tw:py-1.5 tw:px-[7px]",
  "tw:overflow-hidden tw:border-2 tw:border-paper tw:rounded-md tw:bg-accent-soft tw:text-ink",
  "tw:text-[.74rem] tw:leading-[1.25]",
  "tw:[&:nth-child(3n_+_2)]:[background:color-mix(in_srgb,var(--ft-table)_16%,var(--surface))]",
  "tw:[&:is(html_*):nth-child(3n)]:[background:color-mix(in_srgb,var(--ft-data)_16%,var(--surface))]",
].join(" ");
const S3_FIXES =
  "aa-s3-fixes tw:[&_ol]:m-0 tw:[&_ol]:p-0 tw:[&_ol]:list-none tw:[&_ol]:border tw:[&_ol]:border-line tw:[&_ol]:rounded-[10px]";
const S3_FIX = [
  "aa-s3-fix tw:grid tw:grid-cols-[28px_minmax(0,1fr)_minmax(140px,220px)] tw:gap-3 tw:py-2.5 tw:px-3.5",
  "tw:border-t tw:border-t-line tw:first:border-t-0 tw:border-l-3 tw:border-l-warn",
  "tw:[&.aa-tone-bad]:border-l-bad tw:[&_p]:m-0",
].join(" ");
const S3_FIX_N = [
  "aa-s3-fix-n tw:grid tw:place-items-center tw:w-6 tw:h-6 tw:rounded-[50%] tw:bg-paper-2 tw:font-semibold",
  "tw:text-[.82rem]",
].join(" ");
const S3_FIX_SIDE = "aa-s3-fix-side tw:flex tw:flex-col tw:gap-1 tw:text-muted tw:text-[.8rem]";
const S3_FIX_BUCKET =
  "aa-s3-fix-bucket tw:py-[1px] tw:px-1.5 tw:border tw:border-line tw:rounded-[5px] tw:font-mono tw:text-[.74rem]";
const S3_GRID = [
  "aa-s3-grid tw:grid tw:overflow-x-auto tw:border tw:border-line tw:rounded-[10px] tw:text-[.85rem]",
  "tw:[&>div]:min-w-0 tw:[&>div]:py-[7px] tw:[&>div]:px-2.5 tw:[&>div]:border-t tw:[&>div]:border-t-line",
].join(" ");
const S3_GRID_HEAD = [
  "aa-s3-grid-head tw:[&:is(html_*)]:border-t-0 tw:text-muted tw:text-[.72rem] tw:font-semibold",
  "tw:[letter-spacing:.05em] tw:uppercase",
].join(" ");
const S3_GRID_BUCKET = [
  "aa-s3-grid-bucket tw:flex tw:flex-col tw:[&_b]:overflow-hidden tw:[&_b]:font-mono tw:[&_b]:text-ellipsis",
  "tw:[&_b]:whitespace-nowrap tw:[&_span]:text-muted tw:[&_span]:text-[.76rem]",
].join(" ");
const S3_STATE: Record<string, string> = {
  bad: "aa-s3-state-bad tw:text-bad tw:bg-bad-soft tw:font-semibold",
  warn: "aa-s3-state-warn tw:text-warn tw:[background:color-mix(in_srgb,var(--warn)_11%,var(--surface))]",
  ok: "aa-s3-state-ok tw:text-ok",
  unknown: "aa-s3-state-unknown tw:text-muted tw:italic",
};
const S3_GRID_SIZE = "aa-s3-grid-size tw:flex tw:flex-col tw:gap-[3px] tw:text-muted tw:text-[.8rem]";
const S3_GRID_BAR = [
  "aa-s3-grid-bar tw:block tw:h-[5px] tw:rounded-[3px] tw:bg-paper-2 tw:[&_b]:block tw:[&_b]:h-full",
  "tw:[&_b]:rounded-[3px] tw:[&_b]:bg-accent",
].join(" ");
const S3_PASSING =
  "aa-s3-passing tw:mt-2 tw:[&_summary]:cursor-pointer tw:[&_summary]:text-muted tw:[&>.aa-s3-grid]:mt-2";
const S3_QUIET = "tw:text-muted tw:text-[.86rem]";

function BlockTitle({ title }: { title: string }) {
  return title ? <h3 class={B_H}>{title}</h3> : null;
}

export function ImageView({ block }: { block: ImageBlock }) {
  const source = pictureSource(block.mime, block.data);
  if (!source) return <p class={S3_QUIET}>{`A picture (${block.size}) of a type a browser can't show.`}</p>;
  return (
    <figure class="aa-s3-image tw:m-0">
      <img class="tw:max-w-full tw:max-h-[520px] tw:border tw:border-line tw:rounded-lg" src={source} alt="The file" />
    </figure>
  );
}

export function MediaView({ block }: { block: MediaBlock }) {
  const source = safeHref(block.url);
  if (!source) return <p class={S3_QUIET}>This file can't be played here.</p>;
  if (block.media === "video") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: a file from a bucket, with no captions to offer
      <video
        class="aa-s3-media tw:block tw:w-full tw:max-w-[760px] tw:max-h-[480px]"
        controls
        preload="metadata"
        src={source}
      />
    );
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: a file from a bucket, with no captions to offer
    <audio
      class="aa-s3-media tw:block tw:w-full tw:max-w-[760px] tw:max-h-[480px]"
      controls
      preload="metadata"
      src={source}
    />
  );
}

function PictureImage({ picture }: { picture: Picture }) {
  const source = pictureOf(picture);
  if (!source) {
    return <p class={S3_MISSING}>{`${picture.label}: a picture (${picture.size}) a browser can't show`}</p>;
  }
  const size = picture.width && picture.height ? { width: picture.width, height: picture.height } : {};
  return <img src={source} alt={picture.alt || picture.label} loading="lazy" {...size} />;
}

/** A page full size over the report, with ‹ › to the pages beside it; Esc or ✕ closes it. */
function PageViewer({
  pictures,
  at,
  onStep,
  onClose,
  dialog,
}: {
  pictures: Picture[];
  at: number;
  onStep: (step: number) => void;
  onClose: () => void;
  dialog: { current: HTMLDialogElement | null };
}) {
  const picture = pictures[at];
  const where = pictures.length > 1 ? ` · ${at + 1} of ${pictures.length}` : "";
  return (
    <dialog ref={dialog} class={S3_VIEWER} aria-label="The page full size" onClose={onClose}>
      {picture ? (
        <figure>
          <PictureImage picture={picture} />
          <figcaption>{`${picture.label}${where}`}</figcaption>
        </figure>
      ) : null}
      <div class="aa-s3-viewer-bar tw:flex tw:justify-center tw:gap-2 tw:mt-2">
        <button type="button" class={GHOST} aria-label="Previous page" disabled={at === 0} onClick={() => onStep(-1)}>
          <Icon of={ChevronLeft} alone />
        </button>
        <button
          type="button"
          class={GHOST}
          aria-label="Next page"
          disabled={at >= pictures.length - 1}
          onClick={() => onStep(1)}
        >
          <Icon of={ChevronRight} alone />
        </button>
        <button type="button" class={GHOST} aria-label="Back to the report" onClick={() => dialog.current?.close()}>
          <Icon of={X} alone />
        </button>
      </div>
    </dialog>
  );
}

export function PagesView({ block }: { block: PagesBlock }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  const captioned = block.pictures.length > 1;
  const open = (index: number) => {
    setAt(index);
    dialog.current?.showModal();
  };
  return (
    <section class="aa-s3-pages-box">
      <BlockTitle title={block.title} />
      <div
        class={
          captioned
            ? "aa-s3-pages tw:grid tw:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] tw:gap-3.5"
            : "aa-s3-pages tw:grid tw:grid-cols-[minmax(0,620px)] tw:gap-3.5"
        }
      >
        {block.pictures.map((picture, index) => (
          <figure class="tw:m-0" key={`${picture.label}-${index}`}>
            <button type="button" class={S3_PAGE} title="See it full size" onClick={() => open(index)}>
              <PictureImage picture={picture} />
            </button>
            {captioned ? (
              <figcaption class="tw:mt-1 tw:text-muted tw:text-[.8rem] tw:text-center">{picture.label}</figcaption>
            ) : null}
          </figure>
        ))}
      </div>
      <PageViewer
        pictures={block.pictures}
        at={at}
        dialog={dialog}
        onStep={(step) => setAt((now) => stepPage(now, step, block.pictures.length))}
        onClose={() => setAt(0)}
      />
    </section>
  );
}

function FlowTable({ rows }: { rows: string[][] }) {
  const [head, ...body] = rows.length > 1 ? rows : [undefined, ...rows];
  return (
    <div class={S3_FLOW_TABLE}>
      <table>
        {head ? (
          <thead>
            <tr>
              {head.map((cell, index) => (
                <th key={index}>{cell}</th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(row ?? []).map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FlowPiece({ item }: { item: FlowItem }) {
  if ("rows" in item) return <FlowTable rows={item.rows} />;
  if ("picture" in item) {
    return (
      <figure class="aa-s3-flow-picture tw:m-0 tw:[&_img]:max-w-full tw:[&_img]:h-auto">
        <PictureImage picture={item.picture} />
      </figure>
    );
  }
  if (item.role === "page") return <div class={S3_FLOW_PAGE}>{`Page ${item.text}`}</div>;
  if (item.role === "missing") return <p class={S3_MISSING}>{item.text}</p>;
  if (isHeading(item.role)) {
    return <p class={S3_FLOW_HEADS[headingLevel(item.role)]}>{item.text}</p>;
  }
  return <p class={S3_FLOW_P}>{item.text}</p>;
}

export function FlowView({ block }: { block: FlowBlock }) {
  return (
    <section class="aa-s3-flow-box">
      <BlockTitle title={block.title} />
      <div class={S3_FLOW}>
        {groupFlow(block.items).map((group, index) =>
          group.list ? (
            <ul key={index}>
              {group.items.map((item, itemIndex) => (
                <li
                  key={itemIndex}
                  class={"numbered" in item && item.numbered ? "aa-s3-numbered tw:list-none tw:-ml-[1.1em]" : ""}
                >
                  {"text" in item ? item.text : ""}
                </li>
              ))}
            </ul>
          ) : (
            <FlowPiece key={index} item={group.item} />
          ),
        )}
      </div>
    </section>
  );
}

function percent(share: number): string {
  return share < 0.01 ? "<1%" : `${Math.round(share * PERCENT)}%`;
}

export function TreemapView({ block }: { block: TreemapBlock }) {
  const texts = new Map(block.parts.map((part) => [part.label, part.text]));
  const tiles = squarify(
    block.parts.map((part) => ({ label: part.label, value: part.amount, target: "" })),
    MAP_ASPECT,
  );
  return (
    <section class="aa-s3-treemap">
      <BlockTitle title={block.title ? `${block.title} · ${block.total_text}` : block.total_text} />
      {tiles.length ? (
        <div
          class="aa-tm tw:relative tw:w-full tw:max-w-[760px] tw:overflow-hidden tw:rounded-lg tw:bg-paper-2"
          style={{ aspectRatio: String(MAP_ASPECT) }}
        >
          {tiles.map((tile) => {
            const words = `${tile.label}: ${texts.get(tile.label) ?? ""}, ${percent(tile.share)}`;
            const style = {
              left: `${tile.x * PERCENT}%`,
              top: `${tile.y * PERCENT}%`,
              width: `${tile.width * PERCENT}%`,
              height: `${tile.height * PERCENT}%`,
            };
            return (
              <div key={tile.label} class={TM_TILE} style={style} title={words}>
                {tile.share >= LABELLED_SHARE ? (
                  <>
                    <span class={TM_NAME}>{tile.label}</span>
                    <span class="aa-tm-size tw:text-muted tw:whitespace-nowrap">{`${texts.get(tile.label) ?? ""} · ${percent(tile.share)}`}</span>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p class={S3_QUIET}>Nothing here takes any space.</p>
      )}
      {block.note ? <p class={S3_QUIET}>{block.note}</p> : null}
    </section>
  );
}

export function FixesView({ block }: { block: FixesBlock }) {
  return (
    <section class={S3_FIXES}>
      {block.title ? (
        <h3 class={B_H}>
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      <ol>
        {block.items.map((fix) => (
          <li key={fix.key || fix.number} class={`${S3_FIX} aa-tone-${fix.severity === "bad" ? "bad" : "warn"}`}>
            <span class={S3_FIX_N}>{fix.number}</span>
            <div class="aa-s3-fix-body">
              <p class="aa-s3-fix-title tw:font-semibold">{fix.title}</p>
              <p class="aa-s3-fix-why tw:mt-0.5 tw:text-muted tw:text-[.9rem]">
                <Prose parts={fix.why_parts} />
              </p>
              <p class="aa-s3-fix-call tw:mt-1.5">
                <Prose parts={fix.call_parts} />
              </p>
            </div>
            <div class={S3_FIX_SIDE}>
              <span>{fix.clears}</span>
              <span class="aa-s3-fix-buckets tw:flex tw:flex-wrap tw:gap-1">
                {fix.buckets.map((name) => (
                  <span key={name} class={S3_FIX_BUCKET}>
                    {name}
                  </span>
                ))}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function GridCells({ row }: { row: GridRow }) {
  return (
    <>
      <div class={S3_GRID_BUCKET}>
        <b title={row.bucket}>{row.bucket}</b>
        <span>{row.region}</span>
      </div>
      {row.checks.map((check) => (
        <div
          key={check.column}
          class={`aa-s3-grid-cell tw:text-center ${S3_STATE[check.state] ?? ""}`}
          title={check.reason || undefined}
        >
          {check.word}
        </div>
      ))}
      <div class={S3_GRID_SIZE}>
        <span class={S3_GRID_BAR} aria-hidden="true">
          <b style={{ width: barWidth(row.share) }} />
        </span>
        <span>{`${row.size} · ${row.cost}`}</span>
      </div>
    </>
  );
}

function Grid({ columns, rows, headers }: { columns: string[]; rows: GridRow[]; headers: boolean }) {
  return (
    <div class={S3_GRID} style={{ gridTemplateColumns: GRID_COLUMNS(columns.length) }}>
      {headers
        ? ["Bucket", ...columns, "Size · $/month"].map((name) => (
            <div key={name} class={S3_GRID_HEAD}>
              {name}
            </div>
          ))
        : null}
      {rows.map((row) => (
        <GridCells key={row.bucket} row={row} />
      ))}
    </div>
  );
}

export function CheckGridView({ block }: { block: CheckGridBlock }) {
  return (
    <section class="aa-s3-grid-box">
      {block.title ? (
        <h3 class={B_H}>
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      {block.rows.length ? <Grid columns={block.columns} rows={block.rows} headers /> : null}
      {block.more ? <p class={S3_QUIET}>{`and ${block.more.toLocaleString("en-US")} more with problems`}</p> : null}
      {block.passing.length ? (
        <details class={S3_PASSING}>
          <summary>{block.passing_line}</summary>
          <Grid columns={block.columns} rows={block.passing} headers={!block.rows.length} />
        </details>
      ) : null}
    </section>
  );
}
