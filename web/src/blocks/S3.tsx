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

function BlockTitle({ title }: { title: string }) {
  return title ? <h3 class="aa-b-h">{title}</h3> : null;
}

export function ImageView({ block }: { block: ImageBlock }) {
  const source = pictureSource(block.mime, block.data);
  if (!source) return <p class="aa-quiet">{`A picture (${block.size}) of a type a browser can't show.`}</p>;
  return (
    <figure class="aa-s3-image">
      <img src={source} alt="The file" />
    </figure>
  );
}

export function MediaView({ block }: { block: MediaBlock }) {
  const source = safeHref(block.url);
  if (!source) return <p class="aa-quiet">This file can't be played here.</p>;
  if (block.media === "video") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: a file from a bucket, with no captions to offer
      <video class="aa-s3-media" controls preload="metadata" src={source} />
    );
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: a file from a bucket, with no captions to offer
    <audio class="aa-s3-media" controls preload="metadata" src={source} />
  );
}

function PictureImage({ picture }: { picture: Picture }) {
  const source = pictureOf(picture);
  if (!source) {
    return <p class="aa-s3-missing">{`${picture.label}: a picture (${picture.size}) a browser can't show`}</p>;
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
    <dialog ref={dialog} class="aa-s3-viewer" aria-label="The page full size" onClose={onClose}>
      {picture ? (
        <figure>
          <PictureImage picture={picture} />
          <figcaption>{`${picture.label}${where}`}</figcaption>
        </figure>
      ) : null}
      <div class="aa-s3-viewer-bar">
        <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => onStep(-1)}>
          <Icon of={ChevronLeft} alone />
        </button>
        <button type="button" aria-label="Next page" disabled={at >= pictures.length - 1} onClick={() => onStep(1)}>
          <Icon of={ChevronRight} alone />
        </button>
        <button type="button" aria-label="Back to the report" onClick={() => dialog.current?.close()}>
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
      <div class={captioned ? "aa-s3-pages" : "aa-s3-pages aa-s3-one"}>
        {block.pictures.map((picture, index) => (
          <figure key={`${picture.label}-${index}`}>
            <button type="button" class="aa-s3-page" title="See it full size" onClick={() => open(index)}>
              <PictureImage picture={picture} />
            </button>
            {captioned ? <figcaption>{picture.label}</figcaption> : null}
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
    <div class="aa-s3-flow-table">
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
      <figure class="aa-s3-flow-picture">
        <PictureImage picture={item.picture} />
      </figure>
    );
  }
  if (item.role === "page") return <div class="aa-s3-flow-page">{`Page ${item.text}`}</div>;
  if (item.role === "missing") return <p class="aa-s3-missing">{item.text}</p>;
  if (isHeading(item.role)) {
    return <p class={`aa-s3-flow-h aa-s3-flow-h${headingLevel(item.role)}`}>{item.text}</p>;
  }
  return <p class="aa-s3-flow-p">{item.text}</p>;
}

export function FlowView({ block }: { block: FlowBlock }) {
  return (
    <section class="aa-s3-flow-box">
      <BlockTitle title={block.title} />
      <div class="aa-s3-flow">
        {groupFlow(block.items).map((group, index) =>
          group.list ? (
            <ul key={index}>
              {group.items.map((item, itemIndex) => (
                <li key={itemIndex} class={"numbered" in item && item.numbered ? "aa-s3-numbered" : ""}>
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
        <div class="aa-tm" style={{ aspectRatio: String(MAP_ASPECT) }}>
          {tiles.map((tile) => {
            const words = `${tile.label}: ${texts.get(tile.label) ?? ""}, ${percent(tile.share)}`;
            const style = {
              left: `${tile.x * PERCENT}%`,
              top: `${tile.y * PERCENT}%`,
              width: `${tile.width * PERCENT}%`,
              height: `${tile.height * PERCENT}%`,
            };
            return (
              <div key={tile.label} class="aa-tm-tile" style={style} title={words}>
                {tile.share >= LABELLED_SHARE ? (
                  <>
                    <span class="aa-tm-name">{tile.label}</span>
                    <span class="aa-tm-size">{`${texts.get(tile.label) ?? ""} · ${percent(tile.share)}`}</span>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p class="aa-quiet">Nothing here takes any space.</p>
      )}
      {block.note ? <p class="aa-quiet">{block.note}</p> : null}
    </section>
  );
}

export function FixesView({ block }: { block: FixesBlock }) {
  return (
    <section class="aa-s3-fixes">
      {block.title ? (
        <h3 class="aa-b-h">
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      <ol>
        {block.items.map((fix) => (
          <li key={fix.key || fix.number} class={`aa-s3-fix aa-tone-${fix.severity === "bad" ? "bad" : "warn"}`}>
            <span class="aa-s3-fix-n">{fix.number}</span>
            <div class="aa-s3-fix-body">
              <p class="aa-s3-fix-title">{fix.title}</p>
              <p class="aa-s3-fix-why">
                <Prose parts={fix.why_parts} />
              </p>
              <p class="aa-s3-fix-call">
                <Prose parts={fix.call_parts} />
              </p>
            </div>
            <div class="aa-s3-fix-side">
              <span>{fix.clears}</span>
              <span class="aa-s3-fix-buckets">
                {fix.buckets.map((name) => (
                  <span key={name} class="aa-s3-fix-bucket">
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
      <div class="aa-s3-grid-bucket">
        <b title={row.bucket}>{row.bucket}</b>
        <span>{row.region}</span>
      </div>
      {row.checks.map((check) => (
        <div key={check.column} class={`aa-s3-grid-cell aa-s3-state-${check.state}`} title={check.reason || undefined}>
          {check.word}
        </div>
      ))}
      <div class="aa-s3-grid-size">
        <span class="aa-s3-grid-bar" aria-hidden="true">
          <b style={{ width: barWidth(row.share) }} />
        </span>
        <span>{`${row.size} · ${row.cost}`}</span>
      </div>
    </>
  );
}

function Grid({ columns, rows, headers }: { columns: string[]; rows: GridRow[]; headers: boolean }) {
  return (
    <div class="aa-s3-grid" style={{ gridTemplateColumns: GRID_COLUMNS(columns.length) }}>
      {headers
        ? ["Bucket", ...columns, "Size · $/month"].map((name) => (
            <div key={name} class="aa-s3-grid-head">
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
        <h3 class="aa-b-h">
          <Prose parts={block.title_parts} />
        </h3>
      ) : null}
      {block.rows.length ? <Grid columns={block.columns} rows={block.rows} headers /> : null}
      {block.more ? <p class="aa-quiet">{`and ${block.more.toLocaleString("en-US")} more with problems`}</p> : null}
      {block.passing.length ? (
        <details class="aa-s3-passing">
          <summary>{block.passing_line}</summary>
          <Grid columns={block.columns} rows={block.passing} headers={!block.rows.length} />
        </details>
      ) : null}
    </section>
  );
}
